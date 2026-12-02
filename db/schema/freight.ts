
import {
  pgTable,
  text,
  uuid,
  timestamp,
  numeric,
  integer,
  bigint,
  uniqueIndex,
  index,
  check,
  jsonb,
} from "drizzle-orm/pg-core";

import { shipperProfiles, brokerProfiles } from "./profiles";
import { users } from "./users";

export type CancellationPolicySnapshot = {
  version: string;
  customerCancellationTiers: Array<{
    minimumDaysBeforePickup: number;
    refundPercentage: number;
  }>;
  ownerCancellationRefundPercentage: 100;
  requiresOwnerApproval: true;
};

export const DEFAULT_CANCELLATION_POLICY: CancellationPolicySnapshot = {
  version: "2026-11-v1",
  customerCancellationTiers: [
    { minimumDaysBeforePickup: 14, refundPercentage: 100 },
    { minimumDaysBeforePickup: 7, refundPercentage: 50 },
    { minimumDaysBeforePickup: 0, refundPercentage: 0 },
  ],
  ownerCancellationRefundPercentage: 100,
  requiresOwnerApproval: true,
};

import { sql } from "drizzle-orm";

export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    requestNumber: text("request_number").notNull(),

    requestType: text("request_type")
      .$type<"shipper_quote" | "broker_load">()
      .notNull(),

    shipperProfileId: uuid("shipper_profile_id")
      .references(() => shipperProfiles.id, { onDelete: "restrict" }),

    brokerProfileId: uuid("broker_profile_id")
      .references(() => brokerProfiles.id, { onDelete: "restrict" }),

    createdByUserId: text("created_by_user_id")
      .references(() => users.id, { onDelete: "set null" }),

    // Contact information also supports guest requests.
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    contactPhone: text("contact_phone"),

    // Pickup information
    pickupAddress: text("pickup_address").notNull(),
    pickupCity: text("pickup_city").notNull(),
    pickupState: text("pickup_state"),
    pickupPostalCode: text("pickup_postal_code"),
    pickupCountry: text("pickup_country").notNull(),
    pickupDate: timestamp("pickup_date"),
    pickupTimezone: text("pickup_timezone").notNull().default("UTC"),

    // Delivery information
    deliveryAddress: text("delivery_address").notNull(),
    deliveryCity: text("delivery_city").notNull(),
    deliveryState: text("delivery_state"),
    deliveryPostalCode: text("delivery_postal_code"),
    deliveryCountry: text("delivery_country").notNull(),
    deliveryDate: timestamp("delivery_date"),

    cargoDescription: text("cargo_description").notNull(),
    weight: numeric("weight", { precision: 12, scale: 2 }),
    weightUnit: text("weight_unit").default("kg"),

    quantity: integer("quantity").default(1),
    equipmentType: text("equipment_type"),

    length: numeric("length", { precision: 10, scale: 2 }),
    width: numeric("width", { precision: 10, scale: 2 }),
    height: numeric("height", { precision: 10, scale: 2 }),
    dimensionUnit: text("dimension_unit").default("cm"),

    // Monetary values are stored in the smallest currency unit.
    targetRateCents: bigint("target_rate_cents", { mode: "number" }),
    quotedRateCents: bigint("quoted_rate_cents", { mode: "number" }),
    currency: text("currency").notNull().default("USD"),

    status: text("status")
      .$type<
        | "submitted"
        | "under_review"
        | "quoted"
        | "accepted"
        | "rejected"
        | "expired"
        | "cancelled"
      >()
      .notNull()
      .default("submitted"),

    validUntil: timestamp("valid_until"),
    notes: text("notes"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("quotes_request_number_unique").on(table.requestNumber),
    index("quotes_status_idx").on(table.status),
    index("quotes_shipper_idx").on(table.shipperProfileId),
    index("quotes_broker_idx").on(table.brokerProfileId),
    index("quotes_created_at_idx").on(table.createdAt),

    check(
      "quotes_request_type_profile_check",
      sql`
        (
          ${table.requestType} = 'shipper_quote'
          AND ${table.brokerProfileId} IS NULL
        )
        OR
        (
          ${table.requestType} = 'broker_load'
          AND ${table.shipperProfileId} IS NULL
        )
      `
    ),
  ]
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    bookingNumber: text("booking_number").notNull(),

    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "restrict" }),

    status: text("status")
      .$type<
        | "pending_approval"
        | "pending_payment"
        | "confirmed"
        | "scheduled"
        | "in_progress"
        | "completed"
        | "cancelled"
      >()
      .notNull()
      .default("pending_payment"),

    // Agreed booking amount, stored in cents.
   agreedAmountCents: bigint("agreed_amount_cents", {
  mode: "number",
}).notNull(),

    currency: text("currency").notNull().default("USD"),

    // What the customer requested.
    requestedPaymentTerms: text("requested_payment_terms")
      .$type<"full" | "deposit" | "net_15" | "net_30">()
      .notNull()
      .default("full"),

    // Final terms selected by the owner.
    // Null while a net-term request is awaiting approval.
    paymentTerms: text("payment_terms")
      .$type<"full" | "deposit" | "net_15" | "net_30">(),

    paymentTermsStatus: text("payment_terms_status")
      .$type<"not_required" | "pending" | "approved" | "rejected">()
      .notNull()
      .default("not_required"),

    // Owner-approved deposit amount, when applicable.
    depositAmountCents: bigint("deposit_amount_cents", {
      mode: "number",
    }),

    paymentTermsApprovedBy: text("payment_terms_approved_by")
      .references(() => users.id, { onDelete: "set null" }),

    paymentTermsApprovedAt: timestamp("payment_terms_approved_at"),

    confirmedAt: timestamp("confirmed_at"),
    cancelledAt: timestamp("cancelled_at"),
    cancelledByUserId: text("cancelled_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    cancelledByRole: text("cancelled_by_role").$type<
      "owner" | "shipper" | "broker" | "dispatcher" | "driver"
    >(),
    cancellationReason: text("cancellation_reason"),
    cancellationFeeCents: bigint("cancellation_fee_cents", {
      mode: "number",
    }),
    refundStatus: text("refund_status")
      .$type<"none" | "pending_review" | "processing" | "refunded" | "partial" | "failed">()
      .notNull()
      .default("none"),
    cancellationPolicyVersion: text("cancellation_policy_version")
      .notNull()
      .default("2026-11-v1"),
    cancellationPolicySnapshot: jsonb("cancellation_policy_snapshot")
      .$type<CancellationPolicySnapshot>()
      .notNull()
      .default(DEFAULT_CANCELLATION_POLICY),
    pickupTimezone: text("pickup_timezone").notNull().default("UTC"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("bookings_number_unique").on(table.bookingNumber),
    uniqueIndex("bookings_quote_unique").on(table.quoteId),
    index("bookings_status_idx").on(table.status),
    index("bookings_payment_terms_status_idx").on(
      table.paymentTermsStatus
    ),
    index("bookings_cancelled_by_idx").on(table.cancelledByUserId),
    check(
      "bookings_cancellation_fee_nonnegative_check",
      sql`${table.cancellationFeeCents} IS NULL OR ${table.cancellationFeeCents} >= 0`
    ),
  ]
);

export const shipments = pgTable(
  "shipments",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    shipmentNumber: text("shipment_number").notNull(),
    trackingNumber: text("tracking_number").notNull(),

    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),

    status: text("status")
      .$type<
        | "pending"
        | "confirmed"
        | "scheduled"
        | "assigned"
        | "picked_up"
        | "in_transit"
        | "delivered"
        | "cancelled"
        | "exception"
      >()
      .notNull()
      .default("pending"),

    estimatedPickupAt: timestamp("estimated_pickup_at"),
    actualPickupAt: timestamp("actual_pickup_at"),

    estimatedDeliveryAt: timestamp("estimated_delivery_at"),
    actualDeliveryAt: timestamp("actual_delivery_at"),

    currentLocation: text("current_location"),
    internalNotes: text("internal_notes"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("shipments_number_unique").on(table.shipmentNumber),
    uniqueIndex("shipments_tracking_unique").on(table.trackingNumber),
    uniqueIndex("shipments_booking_unique").on(table.bookingId),
    index("shipments_status_idx").on(table.status),
  ]
);
