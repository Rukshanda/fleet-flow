
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { randomUUID } from "node:crypto";

import { db } from "@/db";
import { auth } from "@/lib/auth";

import { quotes, bookings } from "@/db/schema/freight";
import {
  shipperProfiles,
  brokerProfiles,
} from "@/db/schema/profiles";

const responseSchema = z.object({
  decision: z.enum(["accept", "reject"]),
  requestedPaymentTerms: z
    .enum(["full", "deposit", "net_15", "net_30"])
    .optional()
    .default("full"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Validate request origin.
    const origin = request.headers.get("origin");
    const context = await auth.$context;

    if (!origin || !context.isTrustedOrigin(origin)) {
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

    const role = session.user.role;

    if (role !== "shipper" && role !== "broker") {
      return NextResponse.json(
        { message: "You are not authorized to respond to quotes." },
        { status: 403 }
      );
    }

    // 3. Validate quote ID.
    const { id } = await params;

    const validUUID = z.string().uuid().safeParse(id);

    if (!validUUID.success) {
      return NextResponse.json(
        { message: "Invalid quote ID." },
        { status: 400 }
      );
    }

    // 4. Validate request body.
    const body = await request.json().catch(() => null);
    const validation = responseSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          message: "Invalid quote response.",
          errors: validation.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { decision, requestedPaymentTerms } = validation.data;

    // 5. Resolve customer profile.
    let profileId: string | null = null;

    if (role === "shipper") {
      const [profile] = await db
        .select({ id: shipperProfiles.id })
        .from(shipperProfiles)
        .where(eq(shipperProfiles.userId, session.user.id))
        .limit(1);

      profileId = profile?.id ?? null;
    } else {
      const [profile] = await db
        .select({ id: brokerProfiles.id })
        .from(brokerProfiles)
        .where(eq(brokerProfiles.userId, session.user.id))
        .limit(1);

      profileId = profile?.id ?? null;
    }

    if (!profileId) {
      return NextResponse.json(
        { message: "Customer profile not found." },
        { status: 409 }
      );
    }

    // 6. Atomically process the response.
    const result = await db.transaction(async (tx) => {
      // Lock the quote to prevent concurrent acceptance.
      const [quote] = await tx
        .select()
        .from(quotes)
        .where(eq(quotes.id, id))
        .for("update")
        .limit(1);

      // Verify ownership.
      const ownsQuote =
        role === "shipper"
          ? quote?.requestType === "shipper_quote" &&
            quote.shipperProfileId === profileId
          : quote?.requestType === "broker_load" &&
            quote.brokerProfileId === profileId;

      if (!quote || !ownsQuote) {
        return {
          status: 404,
          message: "Quote not found.",
        };
      }

      // Only issued quotes can receive customer responses.
      if (quote.status !== "quoted") {
        return {
          status: 409,
          message: "This quote is no longer available for response.",
        };
      }

      // Check expiration.
      const now = new Date();

      if (quote.validUntil && quote.validUntil <= now) {
        await tx
          .update(quotes)
          .set({
            status: "expired",
            updatedAt: now,
          })
          .where(eq(quotes.id, quote.id));

        return {
          status: 410,
          message: "This quote has expired.",
        };
      }

      // Customer rejects the quote.
      if (decision === "reject") {
        await tx
          .update(quotes)
          .set({
            status: "rejected",
            updatedAt: now,
          })
          .where(eq(quotes.id, quote.id));

        return {
          status: 200,
          message: "Quote rejected successfully.",
        };
      }

      // Acceptance requires an issued rate.
      if (
        quote.quotedRateCents === null ||
        quote.quotedRateCents <= 0
      ) {
        return {
          status: 409,
          message: "This quote does not have a valid quoted rate.",
        };
      }

      // Full payment can proceed without additional approval.
      // Deposit and net terms require owner approval.
      const requiresApproval = requestedPaymentTerms !== "full";

      const bookingStatus = requiresApproval
        ? "pending_approval"
        : "pending_payment";

      const paymentTerms = requiresApproval
        ? null
        : "full";

      const paymentTermsStatus = requiresApproval
        ? "pending"
        : "not_required";

      const bookingNumber =
        `FFB-${Date.now()}-${randomUUID()
          .slice(0, 8)
          .toUpperCase()}`;

      // Create booking.
      const [booking] = await tx
        .insert(bookings)
        .values({
          bookingNumber,
          quoteId: quote.id,
          status: bookingStatus,
          agreedAmountCents: quote.quotedRateCents,
          currency: quote.currency,
          pickupTimezone: quote.pickupTimezone,
          requestedPaymentTerms,
          paymentTerms,
          paymentTermsStatus,
        })
        .returning({
          id: bookings.id,
          bookingNumber: bookings.bookingNumber,
          status: bookings.status,
          agreedAmountCents: bookings.agreedAmountCents,
          currency: bookings.currency,
          requestedPaymentTerms: bookings.requestedPaymentTerms,
          paymentTerms: bookings.paymentTerms,
          paymentTermsStatus: bookings.paymentTermsStatus,
        });

      // Mark quote accepted.
      await tx
        .update(quotes)
        .set({
          status: "accepted",
          updatedAt: now,
        })
        .where(eq(quotes.id, quote.id));

      return {
        status: 201,
        message: "Quote accepted and booking created successfully.",
        booking,
      };
    });

    return NextResponse.json(
      {
        message: result.message,
        ...(result.booking ? { booking: result.booking } : {}),
      },
      { status: result.status }
    );
  } catch (error) {
    console.error("Quote response error:", error);

    return NextResponse.json(
      { message: "Unable to process quote response." },
      { status: 500 }
    );
  }
}
