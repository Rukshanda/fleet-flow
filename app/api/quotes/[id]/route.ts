
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { auth } from "@/lib/auth";

import { quotes } from "@/db/schema/freight";
import {
  shipperProfiles,
  brokerProfiles,
} from "@/db/schema/profiles";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Authenticate customer.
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
        { message: "You are not authorized to view customer quotes." },
        { status: 403 }
      );
    }

    // 2. Validate quote ID.
    const { id } = await params;

    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { message: "Invalid quote ID." },
        { status: 400 }
      );
    }

    // 3. Resolve customer profile.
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

    // 4. Retrieve quote and enforce ownership.
    const [quote] = await db
      .select()
      .from(quotes)
      .where(eq(quotes.id, id))
      .limit(1);

    const ownsQuote =
      role === "shipper"
        ? quote?.requestType === "shipper_quote" &&
          quote.shipperProfileId === profileId
        : quote?.requestType === "broker_load" &&
          quote.brokerProfileId === profileId;

    if (!quote || !ownsQuote) {
      return NextResponse.json(
        { message: "Quote not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        message: "Quote retrieved successfully.",
        quote,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Get customer quote error:", error);

    return NextResponse.json(
      { message: "Unable to retrieve quote." },
      { status: 500 }
    );
  }
}
