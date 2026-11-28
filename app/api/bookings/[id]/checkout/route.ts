
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import {
  bookings,
  quotes,
  payments,
  shipperProfiles,
  brokerProfiles,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { stripe } from "@/lib/stripe";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Validate request origin.
    const origin = request.headers.get("origin");

    if (!origin || !((await auth.$context).isTrustedOrigin(origin))) {
      return NextResponse.json(
        { message: "Untrusted request origin." },
        { status: 403 }
      );
    }

    // 2. Authenticate customer.
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return NextResponse.json(
        { message: "Authentication required." },
        { status: 401 }
      );
    }

    const userId = session.user.id;
    const role = session.user.role;

    if (role !== "shipper" && role !== "broker") {
      return NextResponse.json(
        { message: "Only shippers and brokers can pay for bookings." },
        { status: 403 }
      );
    }

    const { id: bookingId } = await params;

    // 3. Validate booking ID.
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        bookingId
      )
    ) {
      return NextResponse.json(
        { message: "Invalid booking ID." },
        { status: 400 }
      );
    }

    // 4. Confirm the customer owns the booking's quote.
    const [bookingData] = await db
      .select({
        booking: bookings,
        quote: quotes,
      })
      .from(bookings)
      .innerJoin(quotes, eq(bookings.quoteId, quotes.id))
      .where(eq(bookings.id, bookingId))
      .limit(1);

    if (!bookingData) {
      return NextResponse.json(
        { message: "Booking not found." },
        { status: 404 }
      );
    }

    const { booking, quote } = bookingData;

    let ownsQuote = false;

    if (role === "shipper" && quote.shipperProfileId) {
      const [profile] = await db
        .select({ id: shipperProfiles.id })
        .from(shipperProfiles)
        .where(
          and(
            eq(shipperProfiles.id, quote.shipperProfileId),
            eq(shipperProfiles.userId, userId)
          )
        )
        .limit(1);

      ownsQuote = !!profile;
    }

    if (role === "broker" && quote.brokerProfileId) {
      const [profile] = await db
        .select({ id: brokerProfiles.id })
        .from(brokerProfiles)
        .where(
          and(
            eq(brokerProfiles.id, quote.brokerProfileId),
            eq(brokerProfiles.userId, userId)
          )
        )
        .limit(1);

      ownsQuote = !!profile;
    }

    if (!ownsQuote) {
      return NextResponse.json(
        { message: "You do not have access to this booking." },
        { status: 403 }
      );
    }

    // 5. Validate quote and booking state.
    if (quote.status !== "accepted") {
      return NextResponse.json(
        { message: "This quote has not been accepted." },
        { status: 409 }
      );
    }

    if (quote.validUntil && quote.validUntil < new Date()) {
      return NextResponse.json(
        { message: "This quote has expired." },
        { status: 409 }
      );
    }

    if (booking.status !== "pending_payment") {
      return NextResponse.json(
        { message: "This booking is not awaiting payment." },
        { status: 409 }
      );
    }

    if (
      booking.paymentTermsStatus === "pending" ||
      booking.paymentTermsStatus === "rejected"
    ) {
      return NextResponse.json(
        { message: "Payment terms have not been approved by the owner." },
        { status: 409 }
      );
    }

    if (
      booking.paymentTermsStatus !== "not_required" &&
      booking.paymentTermsStatus !== "approved"
    ) {
      return NextResponse.json(
        { message: "Payment terms are not ready for payment." },
        { status: 409 }
      );
    }

    // 6. Determine the payable amount.
    let paymentType: "full" | "deposit";
    let amountCents: number;

    if (booking.paymentTerms === "full") {
      paymentType = "full";
      amountCents = booking.agreedAmountCents;
    } else if (booking.paymentTerms === "deposit") {
      paymentType = "deposit";
      amountCents = booking.depositAmountCents ?? 0;
    } else {
      return NextResponse.json(
        { message: "This booking does not require an online payment." },
        { status: 409 }
      );
    }

    if (
      !Number.isSafeInteger(amountCents) ||
      amountCents <= 0 ||
      (paymentType === "deposit" &&
        amountCents > booking.agreedAmountCents)
    ) {
      return NextResponse.json(
        { message: "Invalid payment amount configured for this booking." },
        { status: 400 }
      );
    }

    const currency = booking.currency.toLowerCase();

    // 7. Create or reuse a pending payment record.
    const payment = await db.transaction(async (tx) => {
      const [lockedBooking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .for("update");

      if (!lockedBooking || lockedBooking.status !== "pending_payment") {
        throw new Error("BOOKING_NOT_PAYABLE");
      }

      const existingPaidPayment = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(
          and(
            eq(payments.bookingId, bookingId),
            eq(payments.status, "succeeded")
          )
        )
        .limit(1);

      if (existingPaidPayment.length > 0) {
        throw new Error("PAYMENT_ALREADY_COMPLETED");
      }

      const [existingPayment] = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.bookingId, bookingId),
            inArray(payments.status, ["pending", "processing"])
          )
        )
        .limit(1)
        .for("update");

      if (existingPayment) {
        return existingPayment;
      }

      const paymentNumber = `FFP-${Date.now()}-${randomUUID()
        .slice(0, 8)
        .toUpperCase()}`;

      const [newPayment] = await tx
        .insert(payments)
        .values({
          bookingId,
          paymentNumber,
          paymentType,
          status: "pending",
          amountCents,
          currency: booking.currency,
          paymentMethod: "card",
          provider: "stripe",
          createdByUserId: userId,
          metadata: {
            source: "booking_checkout",
          },
        })
        .returning();

      return newPayment;
    });

    // 8. Reuse an existing open Stripe Checkout Session.
    if (payment.checkoutSessionId) {
      const existingSession = await stripe.checkout.sessions.retrieve(
        payment.checkoutSessionId
      );

      if (existingSession.status === "open" && existingSession.url) {
        return NextResponse.json({
          message: "Checkout session retrieved successfully.",
          paymentId: payment.id,
          checkoutUrl: existingSession.url,
        });
      }

      if (existingSession.status === "complete") {
        return NextResponse.json(
          {
            message: "Payment is being processed. Please check booking status.",
            paymentId: payment.id,
          },
          { status: 409 }
        );
      }

      if (existingSession.status === "expired") {
        await db
          .update(payments)
          .set({
            status: "expired",
            updatedAt: new Date(),
          })
          .where(eq(payments.id, payment.id));

        return NextResponse.json(
          {
            message: "Checkout session expired. Please try again.",
          },
          { status: 409 }
        );
      }
    }

    // 9. Create Stripe Checkout Session.
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;

    if (!appUrl) {
      throw new Error("Missing NEXT_PUBLIC_APP_URL.");
    }

    const metadata = {
      booking_id: bookingId,
      payment_id: payment.id,
    };

    const checkoutSession = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        client_reference_id: bookingId,

        line_items: [
          {
            price_data: {
              currency,
              product_data: {
                name:
                  paymentType === "deposit"
                    ? `FleetFlow Booking Deposit - ${booking.bookingNumber}`
                    : `FleetFlow Booking Payment - ${booking.bookingNumber}`,
              },
              unit_amount: amountCents,
            },
            quantity: 1,
          },
        ],

        metadata,

        payment_intent_data: {
          metadata,
        },

        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,

        success_url: `${appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/checkout/cancel?booking_id=${bookingId}`,
      },
      {
        idempotencyKey: `booking-checkout-${payment.id}`,
      }
    );

    if (!checkoutSession.url) {
      throw new Error("Stripe did not return a checkout URL.");
    }

    // 10. Save Stripe session details.
    await db
      .update(payments)
      .set({
        checkoutSessionId: checkoutSession.id,
        providerPaymentId:
          typeof checkoutSession.payment_intent === "string"
            ? checkoutSession.payment_intent
            : null,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, payment.id));

    return NextResponse.json({
      message: "Checkout session created successfully.",
      paymentId: payment.id,
      checkoutUrl: checkoutSession.url,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "BOOKING_NOT_PAYABLE") {
        return NextResponse.json(
          { message: "Booking is no longer awaiting payment." },
          { status: 409 }
        );
      }

      if (error.message === "PAYMENT_ALREADY_COMPLETED") {
        return NextResponse.json(
          { message: "This booking has already been paid." },
          { status: 409 }
        );
      }
    }

    console.error("Booking checkout error:", error);

    return NextResponse.json(
      { message: "Unable to create checkout session." },
      { status: 500 }
    );
  }
}
