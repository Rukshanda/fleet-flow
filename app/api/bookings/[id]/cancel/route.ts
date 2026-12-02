
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  bookings,
  quotes,
  payments,
  refunds,
  shipperProfiles,
  brokerProfiles,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { stripe } from "@/lib/stripe";
import { calculateCancellationRefund } from "@/lib/cancellation-policy";
import { calculateRefundablePaymentBalances } from "@/lib/refund-accounting";

const cancellationSchema = z.object({
  reason: z.string().trim().min(3).max(500).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Validate request origin.
    const origin = request.headers.get("origin");

    if (!origin || !(await (await auth.$context).isTrustedOrigin(origin))) {
      return NextResponse.json(
        { message: "Untrusted request origin." },
        { status: 403 }
      );
    }

    // 2. Authenticate and authorize the role.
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

    if (role !== "owner" && role !== "shipper" && role !== "broker") {
      return NextResponse.json(
        { message: "You are not authorized to cancel bookings." },
        { status: 403 }
      );
    }

    // 3. Validate booking ID.
    const { id: bookingId } = await params;

    if (!z.string().uuid().safeParse(bookingId).success) {
      return NextResponse.json(
        { message: "Invalid booking ID." },
        { status: 400 }
      );
    }

    // 4. Validate cancellation reason.
    const body = await request.json().catch(() => ({}));
    const validation = cancellationSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          message: "Invalid cancellation request.",
          errors: validation.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const reason = validation.data.reason ?? null;

    // 5. Process cancellation atomically.
    const result = await db.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .for("update")
        .limit(1);

      if (!booking) {
        return {
          error: true,
          status: 404,
          message: "Booking not found.",
        };
      }

      const [quote] = await tx
        .select()
        .from(quotes)
        .where(eq(quotes.id, booking.quoteId))
        .limit(1);

      if (!quote) {
        throw new Error("BOOKING_QUOTE_NOT_FOUND");
      }

      // Owners can cancel any booking.
      // Customers can only cancel their own bookings.
      if (role !== "owner") {
        let ownsBooking = false;

        if (role === "shipper" && quote.shipperProfileId) {
          const [profile] = await tx
            .select({ id: shipperProfiles.id })
            .from(shipperProfiles)
            .where(
              and(
                eq(shipperProfiles.id, quote.shipperProfileId),
                eq(shipperProfiles.userId, userId)
              )
            )
            .limit(1);

          ownsBooking = !!profile;
        }

        if (role === "broker" && quote.brokerProfileId) {
          const [profile] = await tx
            .select({ id: brokerProfiles.id })
            .from(brokerProfiles)
            .where(
              and(
                eq(brokerProfiles.id, quote.brokerProfileId),
                eq(brokerProfiles.userId, userId)
              )
            )
            .limit(1);

          ownsBooking = !!profile;
        }

        if (!ownsBooking) {
          return {
            error: true,
            status: 403,
            message: "You do not have access to this booking.",
          };
        }
      }

      // Validate booking state.
      if (booking.status === "cancelled") {
        return {
          error: true,
          status: 409,
          message: "This booking has already been cancelled.",
        };
      }

      if (booking.status === "completed") {
        return {
          error: true,
          status: 409,
          message: "Completed bookings cannot be cancelled.",
        };
      }

      if (booking.status === "in_progress") {
        return {
          error: true,
          status: 409,
          message:
            "In-progress bookings require the separate cancellation request and operational review workflow.",
        };
      }

      if (
        !["pending_approval", "pending_payment", "confirmed", "scheduled"].includes(
          booking.status
        )
      ) {
        return {
          error: true,
          status: 409,
          message: "This booking cannot be cancelled in its current state.",
        };
      }

      // Lock payment records before calculating refundable balances.
      const bookingPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.bookingId, bookingId))
        .for("update");

      const refundablePaymentCandidates = bookingPayments.filter(
        (payment) =>
          payment.status === "succeeded" ||
          payment.status === "partially_refunded"
      );

      const paymentIds = refundablePaymentCandidates.map(
        (payment) => payment.id
      );

      // Existing pending and successful refunds reserve part of
      // each payment's refundable balance.
      const existingRefunds =
        paymentIds.length > 0
          ? await tx
              .select()
              .from(refunds)
              .where(inArray(refunds.paymentId, paymentIds))
              .for("update")
          : [];

      const refundablePayments = calculateRefundablePaymentBalances(
        refundablePaymentCandidates,
        existingRefunds
      );

      const totalPaidCents = refundablePayments.reduce(
        (total, item) => total + item.remainingCents,
        0
      );

      // 6. Calculate the suggested refund.
      const calculation =
        totalPaidCents === 0
          ? {
              requiresManualReview: false,
              reviewReason: null,
              daysBeforePickup: null,
              refundPercentage: 0,
              totalPaidCents: 0,
              suggestedRefundCents: 0,
              cancellationFeeCents: 0,
            }
          : calculateCancellationRefund({
              pickupDate: quote.pickupDate,
              pickupTimezone: booking.pickupTimezone,
              totalPaidCents,
              cancellationInitiatedBy:
                role === "owner" ? "company" : "customer",
              policySnapshot: booking.cancellationPolicySnapshot,
            });

      // 7. Create refund records, but do not call Stripe here.
      // Customer refunds require owner approval.
      // Owner-initiated refunds do not require additional approval.
      const refundRows: Array<typeof refunds.$inferInsert> = [];

      if (
        calculation.suggestedRefundCents !== null &&
        calculation.suggestedRefundCents > 0
      ) {
        let remainingRefundCents =
          calculation.suggestedRefundCents;

        for (const item of refundablePayments) {
          if (remainingRefundCents <= 0) break;
          if (item.remainingCents <= 0) continue;

          const amountCents = Math.min(
            item.remainingCents,
            remainingRefundCents
          );

          const refundId = randomUUID();

          refundRows.push({
            id: refundId,
            paymentId: item.payment.id,
            amountCents,
            currency: item.payment.currency,
            status: "pending",
            reason: reason ?? "Booking cancellation",
            idempotencyKey: `refund:${refundId}`,
            approvalStatus:
              role === "owner" ? "not_required" : "pending_review",
            createdByUserId: userId,
          });

          remainingRefundCents -= amountCents;
        }

        if (remainingRefundCents > 0) {
          throw new Error("REFUND_ALLOCATION_FAILED");
        }

        await tx.insert(refunds).values(refundRows);
      }

      // 8. Cancel pending/processing payments.
      // Their open Checkout Sessions will be expired after commit.
      const sessionsToExpire = bookingPayments
        .filter(
          (payment) =>
            (payment.status === "pending" ||
              payment.status === "processing") &&
            payment.checkoutSessionId
        )
        .map((payment) => payment.checkoutSessionId as string);

      const unpaidPaymentIds = bookingPayments
        .filter(
          (payment) =>
            payment.status === "pending" ||
            payment.status === "processing"
        )
        .map((payment) => payment.id);

      if (unpaidPaymentIds.length > 0) {
        await tx
          .update(payments)
          .set({
            status: "canceled",
            updatedAt: new Date(),
          })
          .where(inArray(payments.id, unpaidPaymentIds));
      }

      // 9. Update booking cancellation details.
      const now = new Date();

      const refundStatus =
        calculation.requiresManualReview
          ? "pending_review"
          : calculation.suggestedRefundCents &&
              calculation.suggestedRefundCents > 0
            ? role === "owner"
              ? "processing"
              : "pending_review"
            : "none";

      await tx
        .update(bookings)
        .set({
          status: "cancelled",
          cancelledAt: now,
          cancelledByUserId: userId,
          cancelledByRole: role,
          cancellationReason: reason,
          cancellationFeeCents:
            calculation.cancellationFeeCents,
          refundStatus,
          updatedAt: now,
        })
        .where(eq(bookings.id, bookingId));

      return {
        error: false,
        status: 200,
        message: "Booking cancelled successfully.",
        bookingId,
        cancellationFeeCents:
          calculation.cancellationFeeCents,
        refundPercentage: calculation.refundPercentage,
        suggestedRefundCents:
          calculation.suggestedRefundCents,
        refundStatus,
        refundIds: refundRows.map((refund) => refund.id),
        sessionsToExpire,
        manualReview: calculation.requiresManualReview,
        reviewReason: calculation.reviewReason,
      };
    });

    if (result.error) {
      return NextResponse.json(
        { message: result.message },
        { status: result.status }
      );
    }

    // 10. Expire open Checkout Sessions after the DB transaction.
    // A session that has already completed is handled by the webhook.
    const expirationResults = await Promise.allSettled(
      (result.sessionsToExpire ?? []).map(async (sessionId) => {
        const session =
          await stripe.checkout.sessions.retrieve(sessionId);

        if (session.status === "open") {
          await stripe.checkout.sessions.expire(sessionId);
        }
      })
    );

    const expirationFailures = expirationResults.filter(
      (item) => item.status === "rejected"
    );

    if (expirationFailures.length > 0) {
      console.error(
        "Some Checkout Sessions could not be expired:",
        expirationFailures
      );
    }

    return NextResponse.json(
      {
        message: result.message,
        bookingId: result.bookingId,
        cancellationFeeCents: result.cancellationFeeCents,
        refundPercentage: result.refundPercentage,
        suggestedRefundCents: result.suggestedRefundCents,
        refundStatus: result.refundStatus,
        refundIds: result.refundIds,
        manualReview: result.manualReview,
        reviewReason: result.reviewReason,
        checkoutSessionsExpiration:
          expirationFailures.length === 0
            ? "completed"
            : "requires_review",
      },
      { status: result.status }
    );
  } catch (error) {
    console.error("Booking cancellation error:", error);

    return NextResponse.json(
      { message: "Unable to cancel booking." },
      { status: 500 }
    );
  }
}
