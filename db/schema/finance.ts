import { sql } from "drizzle-orm";

import {
  pgTable,
  text,
  uuid,
  timestamp,
  bigint,
  integer,
  uniqueIndex,
  index,
  jsonb,
  check,
} from "drizzle-orm/pg-core";

import { shipments, bookings } from "./freight";
import { users } from "./users";

// INVOICES
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    invoiceNumber: text("invoice_number").notNull(),

    shipmentId: uuid("shipment_id")
      .notNull()
      .references(() => shipments.id, { onDelete: "restrict" }),

    status: text("status")
      .$type<
        "draft" | "issued" | "partially_paid" | "paid" | "overdue" | "void"
      >()
      .notNull()
      .default("draft"),

    subtotalCents: bigint("subtotal_cents", {
      mode: "number",
    }).notNull(),

    taxAmountCents: bigint("tax_amount_cents", {
      mode: "number",
    })
      .notNull()
      .default(0),

    totalAmountCents: bigint("total_amount_cents", {
      mode: "number",
    }).notNull(),

    currency: text("currency").notNull().default("USD"),

    issuedAt: timestamp("issued_at"),
    dueAt: timestamp("due_at"),
    paidAt: timestamp("paid_at"),

    notes: text("notes"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invoices_number_unique").on(table.invoiceNumber),
    uniqueIndex("invoices_shipment_unique").on(table.shipmentId),
    index("invoices_status_idx").on(table.status),
  ],
);

// PAYMENTS
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    // A payment always belongs to a booking.
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),

    // An invoice may not exist when a deposit is paid.
    invoiceId: uuid("invoice_id").references(() => invoices.id, {
      onDelete: "restrict",
    }),

    paymentNumber: text("payment_number").notNull(),

    paymentType: text("payment_type")
      .$type<"deposit" | "balance" | "full">()
      .notNull(),

    status: text("status")
      .$type<
        | "pending"
        | "processing"
        | "succeeded"
        | "failed"
        | "expired"
        | "canceled"
        | "refunded"
        | "partially_refunded"
      >()
      .notNull()
      .default("pending"),

    amountCents: bigint("amount_cents", {
      mode: "number",
    }).notNull(),

    currency: text("currency").notNull().default("USD"),

    paymentMethod: text("payment_method").$type<
      "card" | "bank_transfer" | "cash" | "other"
    >(),

    provider: text("provider").default("stripe"),

    providerPaymentId: text("provider_payment_id"),
    checkoutSessionId: text("checkout_session_id"),

    paidAt: timestamp("paid_at"),
    failureReason: text("failure_reason"),

    metadata: jsonb("metadata").$type<Record<string, unknown>>(),

    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payments_number_unique").on(table.paymentNumber),
    uniqueIndex("payments_provider_payment_unique").on(table.providerPaymentId),
    uniqueIndex("payments_checkout_session_unique").on(table.checkoutSessionId),
    index("payments_booking_idx").on(table.bookingId),
    index("payments_invoice_idx").on(table.invoiceId),
    index("payments_status_idx").on(table.status),
  ],
);

// STRIPE WEBHOOK EVENTS
export const stripeEvents = pgTable(
  "stripe_events",
  {
    id: text("id").primaryKey(),

    type: text("type").notNull(),

    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),

    status: text("status")
      .$type<"received" | "processed" | "failed">()
      .notNull()
      .default("received"),

    processedAt: timestamp("processed_at"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("stripe_events_status_idx").on(table.status)],
);

// REFUNDS
export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),

    providerRefundId: text("provider_refund_id"),

    amountCents: bigint("amount_cents", {
      mode: "number",
    }).notNull(),

    currency: text("currency").notNull().default("USD"),

    status: text("status")
      .$type<"pending" | "succeeded" | "failed" | "canceled">()
      .notNull()
      .default("pending"),

    reason: text("reason"),

    idempotencyKey: text("idempotency_key"),

    approvalStatus: text("approval_status")
      .$type<"pending_review" | "approved" | "rejected" | "not_required">()
      .notNull()
      .default("pending_review"),

    approvedByUserId: text("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),

    approvedAt: timestamp("approved_at"),

    failureReason: text("failure_reason"),

    metadata: jsonb("metadata").$type<Record<string, unknown>>(),

    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("refunds_provider_refund_unique").on(table.providerRefundId),
    index("refunds_payment_idx").on(table.paymentId),
    index("refunds_status_idx").on(table.status),
    index("refunds_approval_status_idx").on(table.approvalStatus),
    uniqueIndex("refunds_idempotency_key_unique").on(table.idempotencyKey),
    check("refunds_amount_positive_check", sql`${table.amountCents} > 0`),
  ],
);

// CREDIT NOTES — preserve issued invoices; never rewrite their totals.
export const creditNotes = pgTable(
  "credit_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    creditNoteNumber: text("credit_note_number").notNull(),

    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),

    refundId: uuid("refund_id").references(() => refunds.id, {
      onDelete: "restrict",
    }),

    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("USD"),
    reason: text("reason").notNull(),

    status: text("status")
      .$type<"draft" | "issued" | "void">()
      .notNull()
      .default("draft"),

    issuedAt: timestamp("issued_at"),

    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("credit_notes_number_unique").on(table.creditNoteNumber),
    uniqueIndex("credit_notes_refund_unique").on(table.refundId),
    index("credit_notes_invoice_idx").on(table.invoiceId),
    check("credit_notes_amount_positive_check", sql`${table.amountCents} > 0`),
  ],
);

// INVOICE LINE ITEMS
export const invoiceLineItems = pgTable(
  "invoice_line_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),

    type: text("type")
      .$type<"freight" | "accessorial" | "deposit_credit" | "tax" | "other">()
      .notNull(),

    description: text("description").notNull(),

    quantity: integer("quantity").notNull().default(1),

    unitAmountCents: bigint("unit_amount_cents", {
      mode: "number",
    }).notNull(),

    // May be negative for deposit credits.
    amountCents: bigint("amount_cents", {
      mode: "number",
    }).notNull(),

    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("invoice_line_items_invoice_idx").on(table.invoiceId)],
);
