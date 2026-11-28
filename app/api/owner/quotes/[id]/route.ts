
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { auth } from "@/lib/auth";
import { quotes } from "@/db/schema/freight";
import { shipperProfiles, brokerProfiles } from "@/db/schema/profiles";

 
const paramsSchema = z.object({
  id: z.string().uuid(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Authentication
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return NextResponse.json(
        { message: "Authentication required." },
        { status: 401 }
      );
    }

    // 2. Owner authorization
    if (session.user.role !== "owner") {
      return NextResponse.json(
        {
          message: "You are not authorized to access quote details.",
        },
        { status: 403 }
      );
    }

    // 3. Validate quote ID
    const { id } = await params;

    const validation = paramsSchema.safeParse({ id });

    if (!validation.success) {
      return NextResponse.json(
        { message: "Invalid quote ID." },
        { status: 400 }
      );
    }

    // 4. Retrieve quote and associated company information
    const [record] = await db
      .select({
        quote: quotes,
        shipperCompany: shipperProfiles.companyName,
        brokerCompany: brokerProfiles.companyName,
      })
      .from(quotes)
      .leftJoin(
        shipperProfiles,
        eq(quotes.shipperProfileId, shipperProfiles.id)
      )
      .leftJoin(
        brokerProfiles,
        eq(quotes.brokerProfileId, brokerProfiles.id)
      )
      .where(eq(quotes.id, validation.data.id))
      .limit(1);

 
    // 5. Handle missing quote
    if (!record) {
      return NextResponse.json(
        { message: "Quote not found." },
        { status: 404 }
      );
    }

    // 6. Return quote details
    return NextResponse.json(
      {
        message: "Quote details retrieved successfully.",
        data: {
          ...record.quote,
          shipperCompany: record.shipperCompany,
          brokerCompany: record.brokerCompany,
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Owner quote detail retrieval error:", error);

    return NextResponse.json(
      { message: "Unable to retrieve quote details." },
      { status: 500 }
    );
  }
}


// PATCH



const updateQuoteSchema = z.object({
 status: z.enum([
  "under_review",
  "quoted",
  "rejected",
  "cancelled",
]).optional(),

  quotedRateCents: z.coerce.number()
    .positive()
    .finite()
    .optional(),

  currency: z.string()
    .trim()
    .length(3)
    .regex(/^[A-Za-z]{3}$/)
    .transform((value) => value.toUpperCase())
    .optional(),

  validUntil: z.string()
    .datetime({ offset: true })
    .nullable()
    .optional(),
}).strict().refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field must be provided." }
);

const allowedTransitions = {
  submitted: ["under_review", "rejected", "cancelled"],
  under_review: ["quoted", "rejected", "cancelled"],
  quoted: ["rejected", "cancelled"],
  accepted: [],
  rejected: [],
  expired: [],
  cancelled: [],
} as const;

type QuoteStatus = keyof typeof allowedTransitions;

function canTransitionQuote(
  currentStatus: QuoteStatus,
  nextStatus: QuoteStatus
): boolean {
  const allowed: readonly QuoteStatus[] =
    allowedTransitions[currentStatus];

  return allowed.includes(nextStatus);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Authentication
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return NextResponse.json(
        { message: "Authentication required." },
        { status: 401 }
      );
    }

    // 2. Owner authorization
    if (session.user.role !== "owner") {
      return NextResponse.json(
        { message: "You are not authorized to manage quotes." },
        { status: 403 }
      );
    }

    // 3. Validate quote ID
    const { id } = await params;

    const idValidation = z.string().uuid().safeParse(id);

    if (!idValidation.success) {
      return NextResponse.json(
        { message: "Invalid quote ID." },
        { status: 400 }
      );
    }

    // 4. Validate request body
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { message: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const validation = updateQuoteSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          message: "Invalid quote update.",
          errors: validation.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const updates = validation.data;

    // 5. Retrieve existing quote
    const [existingQuote] = await db
      .select()
      .from(quotes)
      .where(eq(quotes.id, idValidation.data))
      .limit(1);

    if (!existingQuote) {
      return NextResponse.json(
        { message: "Quote not found." },
        { status: 404 }
      );
    }

    // 6. Validate status transition
    if (
      updates.status &&
      !canTransitionQuote(existingQuote.status, updates.status)
    ) {
      return NextResponse.json(
        {
          message: `Cannot change quote status from '${existingQuote.status}' to '${updates.status}'.`,
        },
        { status: 409 }
      );
    }

    // 7. Prevent changes to an already-issued offer
    if (
      existingQuote.status === "quoted" &&
      (
        updates.quotedRateCents !== undefined ||
        updates.currency !== undefined ||
        updates.validUntil !== undefined
      )
    ) {
      return NextResponse.json(
        {
          message: "An issued quote cannot be modified. Offer revisions are not supported yet.",
        },
        { status: 409 }
      );
    }

    // 8. Validate offer expiry
    if (updates.validUntil !== undefined && updates.validUntil !== null) {
      if (new Date(updates.validUntil).getTime() <= Date.now()) {
        return NextResponse.json(
          { message: "Quote validity must be a future date." },
          { status: 400 }
        );
      }
    }

    // 9. A quote must have a price before it can be issued
    const finalquotedRateCents =
      updates.quotedRateCents ?? Number(existingQuote.quotedRateCents);

    const finalStatus =
      updates.status ?? existingQuote.status;

  if (finalStatus === "quoted" &&
    (!Number.isFinite(finalquotedRateCents) || finalquotedRateCents <= 0)) {
      return NextResponse.json(
        {
          message: "A valid quoted rate is required before issuing a quote.",
        },
        { status: 400 }
      );
    }

    // 10. Prepare update
const updateData: {
  status?: "submitted" | "under_review" | "quoted" |
    "accepted" | "rejected" | "expired" | "cancelled";
  quotedRateCents?: number;
  currency?: string;
  validUntil?: Date | null;
  updatedAt: Date;
} = {
  updatedAt: new Date(),
};

    if (updates.status) {
      updateData.status = updates.status;
    }

  if (updates.quotedRateCents !== undefined) {
  updateData.quotedRateCents = Math.round(updates.quotedRateCents);
}

    if (updates.currency) {
      updateData.currency = updates.currency;
    }

    if (updates.validUntil !== undefined) {
      updateData.validUntil = updates.validUntil
        ? new Date(updates.validUntil)
        : null;
    }

    // 11. Update quote
    const [updatedQuote] = await db
      .update(quotes)
      .set(updateData)
      .where(
        and(
          eq(quotes.id, idValidation.data),
          eq(quotes.status, existingQuote.status)
        )
      )
      .returning();

    if (!updatedQuote) {
      return NextResponse.json(
        {
          message: "Quote was modified by another request. Please refresh and try again.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        message: "Quote updated successfully.",
        data: updatedQuote,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Owner quote update error:", error);

    return NextResponse.json(
      { message: "Unable to update quote." },
      { status: 500 }
    );
  }
}
