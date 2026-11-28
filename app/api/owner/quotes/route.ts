
import { NextResponse } from "next/server";
import {
  and,
  count,
  desc,
  eq,
  ilike,
  or,
} from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { auth } from "@/lib/auth";
import { quotes } from "@/db/schema/freight";
import {
  shipperProfiles,
  brokerProfiles,
} from "@/db/schema/profiles";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),

  status: z.enum([
    "submitted",
    "under_review",
    "quoted",
    "accepted",
    "rejected",
    "expired",
    "cancelled",
  ]).optional(),

  requestType: z.enum([
    "shipper_quote",
    "broker_load",
  ]).optional(),

  search: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === ""
        ? undefined
        : value,
    z.string().trim().max(100).optional()
  ),
});

export async function GET(request: Request) {
  try {
    // 1. Authenticate the requester.
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return NextResponse.json(
        { message: "Authentication required." },
        { status: 401 }
      );
    }

    // 2. Only the owner can access quote management.
    if (session.user.role !== "owner") {
      return NextResponse.json(
        { message: "You are not authorized to access quote management." },
        { status: 403 }
      );
    }

    // 3. Validate query parameters.
    const searchParams = new URL(request.url).searchParams;

    const validation = querySchema.safeParse({
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      status: searchParams.get("status") ?? undefined,
      requestType: searchParams.get("requestType") ?? undefined,
      search: searchParams.get("search") ?? undefined,
    });

    if (!validation.success) {
      return NextResponse.json(
        {
          message: "Invalid quote filters.",
          errors: z.flattenError(validation.error).fieldErrors,
        },
        { status: 400 }
      );
    }

    const { page, limit, status, requestType, search } =
      validation.data;

    // 4. Build database filters.
    const conditions = [];

    if (status) {
      conditions.push(eq(quotes.status, status));
    }

    if (requestType) {
      conditions.push(eq(quotes.requestType, requestType));
    }

    if (search) {
      conditions.push(
        or(
          ilike(quotes.requestNumber, `%${search}%`),
          ilike(quotes.contactName, `%${search}%`),
          ilike(quotes.contactEmail, `%${search}%`),
          ilike(quotes.pickupCity, `%${search}%`),
          ilike(quotes.deliveryCity, `%${search}%`)
        )!
      );
    }

    const whereClause = conditions.length
      ? and(...conditions)
      : undefined;

    // 5. Calculate pagination.
    const offset = (page - 1) * limit;

    // 6. Fetch quote records.
    const [quoteRecords, countResult] = await Promise.all([
      db
        .select({
          id: quotes.id,
          requestNumber: quotes.requestNumber,
          requestType: quotes.requestType,
          status: quotes.status,

          contactName: quotes.contactName,
          contactEmail: quotes.contactEmail,
          contactPhone: quotes.contactPhone,

          shipperCompany: shipperProfiles.companyName,
          brokerCompany: brokerProfiles.companyName,

          pickupCity: quotes.pickupCity,
          pickupCountry: quotes.pickupCountry,
          deliveryCity: quotes.deliveryCity,
          deliveryCountry: quotes.deliveryCountry,

          cargoDescription: quotes.cargoDescription,
          targetRateCents: quotes.targetRateCents,
          currency: quotes.currency,

          createdAt: quotes.createdAt,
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
        .where(whereClause)
        .orderBy(desc(quotes.createdAt))
        .limit(limit)
        .offset(offset),

      db
        .select({ total: count() })
        .from(quotes)
        .where(whereClause),
    ]);

    const total = Number(countResult[0]?.total ?? 0);

    // 7. Return paginated results.
    return NextResponse.json(
      {
        message: "Quotes retrieved successfully.",
        data: quoteRecords,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
          hasNextPage: page * limit < total,
          hasPreviousPage: page > 1,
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
    console.error("Owner quotes retrieval error:", error);

    return NextResponse.json(
      { message: "Unable to retrieve quotes." },
      { status: 500 }
    );
  }
}
