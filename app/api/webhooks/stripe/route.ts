import { NextRequest, NextResponse } from "next/server";
import { and, eq, ne, or } from "drizzle-orm";
import Stripe from "stripe";

import { db } from "@/db";
import { bookings, payments, stripeEvents } from "@/db/schema";
import { stripe } from "@/lib/stripe";

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function findPayment(
  tx: Transaction,
  identifiers: {
    paymentId?: string | null;
    sessionId?: string | null;
    paymentIntentId?: string | null;
  }
) {
  const conditions = [];

  if (identifiers.paymentId) {
    conditions.push(eq(payments.id, identifiers.paymentId));
  }

  if (identifiers.sessionId) {
    conditions.push(
      eq(payments.checkoutSessionId, identifiers.sessionId)
    );
  }

  if (identifiers.paymentIntentId) {
    conditions.push(
      eq(payments.providerPaymentId, identifiers.paymentIntentId)
    );
  }

  if (!conditions.length) return null;

  const [payment] = await tx
    .select()
    .from(payments)
    .where(or(...conditions))
    .limit(1)
    .for("update");

  return payment ?? null;
}

async function markForReview(
  tx: Transaction,
  paymentId: string,
  reason: string
) {
  const [payment] = await tx
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1);

  if (!payment) return;

  await tx
    .update(payments)
    .set({
      metadata: {
        ...((payment.metadata ?? {}) as Record<string, unknown>),
        requiresManualReview: true,
        reviewReason: reason,
      },
      updatedAt: new Date(),
    })
    .where(eq(payments.id, paymentId));
}

async function processSuccessfulCheckout(
  tx: Transaction,
  session: Stripe.Checkout.Session
) {
  const payment = await findPayment(tx, {
    paymentId: session.metadata?.payment_id,
    sessionId: session.id,
  });

  if (!payment) {
    throw new Error(`Payment not found for session ${session.id}`);
  }

  const bookingId = session.metadata?.booking_id;

  if (
    !bookingId ||
    bookingId !== payment.bookingId ||
    session.client_reference_id !== payment.bookingId
  ) {
    await markForReview(
      tx,
      payment.id,
      "Stripe session booking/payment reference mismatch."
    );
    return;
  }

  if (
    session.amount_total !== payment.amountCents ||
    session.currency?.toLowerCase() !== payment.currency.toLowerCase()
  ) {
    await markForReview(
      tx,
      payment.id,
      "Stripe payment amount or currency does not match the database."
    );
    return;
  }

  const [booking] = await tx
    .select()
    .from(bookings)
    .where(eq(bookings.id, payment.bookingId))
    .limit(1)
    .for("update");

  if (!booking) {
    await markForReview(tx, payment.id, "Associated booking was not found.");
    return;
  }

  // Never silently confirm a canceled booking or accept a second payment.
const [anotherSuccessfulPayment] = await tx
  .select({ id: payments.id })
  .from(payments)
  .where(
    and(
      eq(payments.bookingId, booking.id),
      eq(payments.status, "succeeded"),
      ne(payments.id, payment.id)
    )
  )
  .limit(1);

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  await tx
    .update(payments)
    .set({
      status: "succeeded",
      providerPaymentId: paymentIntentId,
      paidAt: payment.paidAt ?? new Date(),
      updatedAt: new Date(),
      metadata: {
        ...((payment.metadata ?? {}) as Record<string, unknown>),
        stripeSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
      },
    })
    .where(eq(payments.id, payment.id));

  if (booking.status !== "pending_payment") {
    await markForReview(
      tx,
      payment.id,
      booking.status === "cancelled"
        ? "Payment succeeded after booking cancellation."
        : "Payment succeeded while booking was not awaiting payment."
    );
    return;
  }

  if (anotherSuccessfulPayment) {
    await markForReview(
      tx,
      payment.id,
      "Another successful payment already exists for this booking."
    );
    return;
  }

  await tx
    .update(bookings)
    .set({
      status: "confirmed",
      confirmedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(bookings.id, booking.id));
}

export async function POST(request: NextRequest) {
  if (!webhookSecret) {
    console.error("Missing STRIPE_WEBHOOK_SECRET.");
    return NextResponse.json(
      { message: "Webhook configuration error." },
      { status: 500 }
    );
  }

  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json(
      { message: "Missing Stripe signature." },
      { status: 400 }
    );
  }

  let event: Stripe.Event;

  try {
    const rawBody = await request.text();

    event = stripe.webhooks.constructEvent(
      rawBody,
      signature,
      webhookSecret
    );
  } catch (error) {
    console.error("Stripe signature verification failed:", error);

    return NextResponse.json(
      { message: "Invalid webhook signature." },
      { status: 400 }
    );
  }

  try {
    await db.transaction(async (tx) => {
      // Insert and process the event in the same transaction.
      // A failed transaction rolls back the event record, allowing retries.
      const [insertedEvent] = await tx
        .insert(stripeEvents)
        .values({
          id: event.id,
          type: event.type,
          payload: event as unknown as Record<string, unknown>,
          status: "received",
        })
        .onConflictDoNothing()
        .returning({ id: stripeEvents.id });

      if (!insertedEvent) {
        // Stripe has already delivered this event.
        return;
      }

      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object as Stripe.Checkout.Session;

          if (session.payment_status === "paid") {
            await processSuccessfulCheckout(tx, session);
          } else {
            const payment = await findPayment(tx, {
              paymentId: session.metadata?.payment_id,
              sessionId: session.id,
            });

            if (payment && payment.status === "pending") {
              await tx
                .update(payments)
                .set({
                  status: "processing",
                  updatedAt: new Date(),
                })
                .where(eq(payments.id, payment.id));
            }
          }

          break;
        }

        case "checkout.session.async_payment_succeeded": {
          const session = event.data.object as Stripe.Checkout.Session;

          if (session.payment_status === "paid") {
            await processSuccessfulCheckout(tx, session);
          }

          break;
        }

        case "checkout.session.async_payment_failed": {
          const session = event.data.object as Stripe.Checkout.Session;

          const payment = await findPayment(tx, {
            paymentId: session.metadata?.payment_id,
            sessionId: session.id,
          });

          if (payment && payment.status !== "succeeded") {
            await tx
              .update(payments)
              .set({
                status: "failed",
                failureReason: "Stripe asynchronous payment failed.",
                updatedAt: new Date(),
              })
              .where(eq(payments.id, payment.id));
          }

          break;
        }

        case "checkout.session.expired": {
          const session = event.data.object as Stripe.Checkout.Session;

          const payment = await findPayment(tx, {
            paymentId: session.metadata?.payment_id,
            sessionId: session.id,
          });

          if (payment && payment.status === "pending") {
            await tx
              .update(payments)
              .set({
                status: "expired",
                updatedAt: new Date(),
              })
              .where(eq(payments.id, payment.id));
          }

          break;
        }

        case "charge.refunded": {
          const charge = event.data.object as Stripe.Charge;

          const paymentIntentId =
            typeof charge.payment_intent === "string"
              ? charge.payment_intent
              : charge.payment_intent?.id;

          const payment = await findPayment(tx, {
            paymentIntentId,
          });

          if (payment) {
            const fullyRefunded =
              charge.amount_refunded >= charge.amount;

            await tx
              .update(payments)
              .set({
                status: fullyRefunded
                  ? "refunded"
                  : "partially_refunded",
                updatedAt: new Date(),
                metadata: {
                  ...((payment.metadata ?? {}) as Record<string, unknown>),
                  stripeAmountRefunded: charge.amount_refunded,
                },
              })
              .where(eq(payments.id, payment.id));
          }

          break;
        }

        case "charge.dispute.created": {
          const dispute = event.data.object as Stripe.Dispute;

          const paymentIntentId =
            typeof dispute.payment_intent === "string"
              ? dispute.payment_intent
              : dispute.payment_intent?.id;

          const payment = await findPayment(tx, {
            paymentIntentId,
          });

          if (payment) {
            await markForReview(
              tx,
              payment.id,
              `Stripe dispute created: ${dispute.id}`
            );
          }

          break;
        }

        case "payment_intent.payment_failed": {
  const intent = event.data.object as Stripe.PaymentIntent;

  const payment = await findPayment(tx, {
    paymentId: intent.metadata?.payment_id,
    paymentIntentId: intent.id,
  });

  if (payment && payment.status !== "succeeded") {
    await tx
      .update(payments)
      .set({
        status: "failed",
        providerPaymentId: intent.id,
        failureReason:
          intent.last_payment_error?.message ??
          "Stripe payment failed.",
        updatedAt: new Date(),
      })
      .where(eq(payments.id, payment.id));
  }

  break;
}
        default:
          // Unhandled event types are recorded and safely acknowledged.
          break;
      }

      await tx
        .update(stripeEvents)
        .set({
          status: "processed",
          processedAt: new Date(),
        })
        .where(eq(stripeEvents.id, event.id));
    });

    return NextResponse.json({
      received: true,
      message: "Webhook event processed successfully.",
    });
  } catch (error) {
    console.error("Stripe webhook processing failed:", {
      eventId: event.id,
      eventType: event.type,
      error,
    });

    // A non-2xx response tells Stripe to retry.
    return NextResponse.json(
      { message: "Webhook processing failed." },
      { status: 500 }
    );
  }
}