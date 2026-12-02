
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { randomUUID } from "node:crypto";

import { db } from "@/db";
import { auth } from "@/lib/auth";

import { quotes } from "@/db/schema/freight";
import {
  shipperProfiles,
  brokerProfiles,
} from "@/db/schema/profiles";

// Normalize empty optional form fields.
const optionalText = (max: number) =>
  z.preprocess(
    (value) => value === "" || value == null ? undefined : value,
    z.string().trim().max(max).optional()
  );

const optionalNumber = (positive = true) =>
  z.preprocess(
    (value) => value === "" || value == null ? undefined : value,
    positive
      ? z.coerce.number().positive().optional()
      : z.coerce.number().min(1).optional()
  );

const optionalDate = z.preprocess(
  (value) => value === "" || value == null ? undefined : value,
  z.coerce.date().optional()
);

const pickupTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(
    (timezone) => {
      try {
        new Intl.DateTimeFormat("en-US", {
          timeZone: timezone,
        });

        return true;
      } catch {
        return false;
      }
    },
    { message: "Invalid IANA timezone." }
  )
  .default("UTC");

const quoteSchema = z.object({
  requestType: z.enum(["shipper_quote", "broker_load"]),

  // Required for guests; authenticated users use their account details.
  contactName: optionalText(160),
  contactEmail: z.preprocess(
    (value) => value === "" || value == null ? undefined : value,
    z.string().trim().email().max(254).optional()
  ),
  contactPhone: optionalText(30),

  pickupAddress: z.string().trim().min(3).max(300),
  pickupCity: z.string().trim().min(2).max(100),
  pickupState: optionalText(100),
  pickupPostalCode: optionalText(30),
  pickupCountry: z.string().trim().min(2).max(100),
  pickupDate: optionalDate,
  pickupTimezone: pickupTimezoneSchema,

  deliveryAddress: z.string().trim().min(3).max(300),
  deliveryCity: z.string().trim().min(2).max(100),
  deliveryState: optionalText(100),
  deliveryPostalCode: optionalText(30),
  deliveryCountry: z.string().trim().min(2).max(100),
  deliveryDate: optionalDate,

  cargoDescription: z.string().trim().min(3).max(1000),
  weight: optionalNumber(),
  weightUnit: optionalText(20),

  quantity: z.preprocess(
    (value) => value === "" || value == null ? 1 : value,
    z.coerce.number().int().min(1).max(100000)
  ),

  equipmentType: optionalText(100),

  length: optionalNumber(),
  width: optionalNumber(),
  height: optionalNumber(),
  dimensionUnit: optionalText(20),

  // Monetary values must be provided in integer cents.
targetRateCents: z.preprocess(
  (value) => value === "" || value == null ? undefined : value,
  z.coerce.number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .optional()
),

  notes: optionalText(2000),
});

function numericValue(value?: number) {
  return value === undefined ? undefined : String(value);
}


export async function POST(request: Request) {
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

    // 2. Check whether the requester is authenticated.
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    // 3. Validate submitted data.
    const body = await request.json().catch(() => null);
    const validation = quoteSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          message: "Invalid quote request details.",
          errors: validation.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = validation.data;

    // 4. Determine the requester's identity and profile.
    let shipperProfileId: string | null = null;
    let brokerProfileId: string | null = null;

    let contactName = data.contactName;
    let contactEmail = data.contactEmail;
    let contactPhone = data.contactPhone;

    if (session) {
      const role = session.user.role;

      if (role !== "shipper" && role !== "broker") {
        return NextResponse.json(
          { message: "You are not authorized to submit freight requests." },
          { status: 403 }
        );
      }

      const expectedRequestType =
        role === "shipper" ? "shipper_quote" : "broker_load";

      if (data.requestType !== expectedRequestType) {
        return NextResponse.json(
          { message: "Request type does not match your account role." },
          { status: 403 }
        );
      }

      contactName = session.user.name;
      contactEmail = session.user.email;

      if (role === "shipper") {
        const [profile] = await db
          .select({
            id: shipperProfiles.id,
            phone: shipperProfiles.phone,
          })
          .from(shipperProfiles)
          .where(eq(shipperProfiles.userId, session.user.id))
          .limit(1);

        if (!profile) {
          return NextResponse.json(
            { message: "Shipper profile not found. Complete your registration first." },
            { status: 409 }
          );
        }

        shipperProfileId = profile.id;
        contactPhone = contactPhone || profile.phone || undefined;
      } else {
        const [profile] = await db
          .select({
            id: brokerProfiles.id,
            phone: brokerProfiles.phone,
          })
          .from(brokerProfiles)
          .where(eq(brokerProfiles.userId, session.user.id))
          .limit(1);

        if (!profile) {
          return NextResponse.json(
            { message: "Broker profile not found. Complete your registration first." },
            { status: 409 }
          );
        }

        brokerProfileId = profile.id;
        contactPhone = contactPhone || profile.phone || undefined;
      }
    } else {
      // Guest requests must provide their own contact information.
      if (!contactName || !contactEmail) {
        return NextResponse.json(
          {
            message: "Contact name and email are required for guest requests.",
          },
          { status: 400 }
        );
      }
    }

    // 5. Generate a unique request number.
    const requestNumber =
      `FFQ-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`;

    // 6. Save the quote request.
    const [createdQuote] = await db
      .insert(quotes)
      .values({
        requestNumber,

        requestType: data.requestType,

        shipperProfileId,
        brokerProfileId,

        createdByUserId: session?.user.id ?? null,

        contactName,
        contactEmail,
        contactPhone,

        pickupAddress: data.pickupAddress,
        pickupCity: data.pickupCity,
        pickupState: data.pickupState,
        pickupPostalCode: data.pickupPostalCode,
        pickupCountry: data.pickupCountry,
        pickupDate: data.pickupDate,
        pickupTimezone: data.pickupTimezone,

        deliveryAddress: data.deliveryAddress,
        deliveryCity: data.deliveryCity,
        deliveryState: data.deliveryState,
        deliveryPostalCode: data.deliveryPostalCode,
        deliveryCountry: data.deliveryCountry,
        deliveryDate: data.deliveryDate,

        cargoDescription: data.cargoDescription,
        weight: numericValue(data.weight),
        weightUnit: data.weightUnit ?? "kg",

        quantity: data.quantity,
        equipmentType: data.equipmentType,

        length: numericValue(data.length),
        width: numericValue(data.width),
        height: numericValue(data.height),
        dimensionUnit: data.dimensionUnit ?? "cm",

targetRateCents: data.targetRateCents,
 
        notes: data.notes,
      })
      .returning({
        id: quotes.id,
        requestNumber: quotes.requestNumber,
        requestType: quotes.requestType,
        status: quotes.status,
        createdAt: quotes.createdAt,
      });

    return NextResponse.json(
      {
        message: "Freight request submitted successfully.",
        quote: createdQuote,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Quote submission error:", error);

    return NextResponse.json(
      { message: "Unable to submit freight request." },
      { status: 500 }
    );
  }
}
