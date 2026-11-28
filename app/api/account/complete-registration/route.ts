
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { db } from "@/db";

import { users } from "@/db/schema/users";
import {
  shipperProfiles,
  brokerProfiles,
} from "@/db/schema/profiles";

const onboardingSchema = z.object({
  role: z.enum(["shipper", "broker"]),

  companyName: z.string().trim().min(2).max(160),

  phone: z.string().trim().max(30).optional(),

website: z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().url().optional()
),

  address: z.string().trim().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    const context = await auth.$context;

    if (!origin || !context.isTrustedOrigin(origin)) {
      return NextResponse.json(
        { message: "Untrusted request origin." },
        { status: 403 }
      );
    }

    // 1. Verify the authenticated session.
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return NextResponse.json(
        { message: "Authentication required." },
        { status: 401 }
      );
    }

    // 2. Validate the onboarding data.
    const body = await request.json().catch(() => null);
    const validation = onboardingSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          message: "Invalid registration details.",
          errors: validation.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { role, companyName, phone, website, address } =
      validation.data;

    // 3. Only newly registered public users can complete onboarding.
    if (session.user.role !== "shipper") {
      return NextResponse.json(
        { message: "Account onboarding is already completed." },
        { status: 409 }
      );
    }

    // 4. Create the correct profile and update the role atomically.
    const result = await db.transaction(async (tx) => {
      const [existingShipper] = await tx
        .select({ id: shipperProfiles.id })
        .from(shipperProfiles)
        .where(eq(shipperProfiles.userId, session.user.id))
        .limit(1);

      const [existingBroker] = await tx
        .select({ id: brokerProfiles.id })
        .from(brokerProfiles)
        .where(eq(brokerProfiles.userId, session.user.id))
        .limit(1);

      if (existingShipper || existingBroker) {
        return false;
      }

      await tx
        .update(users)
        .set({
          role,
          updatedAt: new Date(),
        })
        .where(eq(users.id, session.user.id));

      const profileData = {
        userId: session.user.id,
        companyName,
        phone,
        website,
        address,
      };

      if (role === "shipper") {
        await tx.insert(shipperProfiles).values(profileData);
      } else {
        await tx.insert(brokerProfiles).values(profileData);
      }

      return true;
    });

    if (!result) {
      return NextResponse.json(
        { message: "A company profile already exists." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        message: "Registration completed successfully.",
        role,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Registration onboarding error:", error);

    return NextResponse.json(
      { message: "Unable to complete registration." },
      { status: 500 }
    );
  }
}
