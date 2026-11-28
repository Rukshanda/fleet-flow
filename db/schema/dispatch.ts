
import {
  pgTable,
  text,
  uuid,
  timestamp,
  boolean,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";


import { sql } from "drizzle-orm";

import { shipments } from "./freight";
import { driverProfiles, vehicles } from "./fleet";
import { users } from "./users";

export const dispatchAssignments = pgTable(
  "dispatch_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    shipmentId: uuid("shipment_id")
      .notNull()
      .references(() => shipments.id, { onDelete: "restrict" }),

    driverProfileId: uuid("driver_profile_id")
      .notNull()
      .references(() => driverProfiles.id, { onDelete: "restrict" }),

    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),

    dispatcherUserId: text("dispatcher_user_id")
      .references(() => users.id, { onDelete: "set null" }),

    status: text("status")
      .$type<
        | "pending"
        | "assigned"
        | "accepted"
        | "in_progress"
        | "completed"
        | "cancelled"
        | "reassigned"
      >()
      .notNull()
      .default("assigned"),

    assignedAt: timestamp("assigned_at").notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at"),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),

    cancellationReason: text("cancellation_reason"),
    notes: text("notes"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("dispatch_assignments_shipment_idx").on(table.shipmentId),
    index("dispatch_assignments_driver_idx").on(table.driverProfileId),
    index("dispatch_assignments_vehicle_idx").on(table.vehicleId),
    index("dispatch_assignments_status_idx").on(table.status),

    uniqueIndex("dispatch_one_active_shipment")
  .on(table.shipmentId)
  .where(
    sql`${table.status} IN ('pending', 'assigned', 'accepted', 'in_progress')`
  ),

uniqueIndex("dispatch_one_active_driver")
  .on(table.driverProfileId)
  .where(
    sql`${table.status} IN ('pending', 'assigned', 'accepted', 'in_progress')`
  ),

uniqueIndex("dispatch_one_active_vehicle")
  .on(table.vehicleId)
  .where(
    sql`${table.status} IN ('pending', 'assigned', 'accepted', 'in_progress')`
  ),
  ]

  
);

export const trackingEvents = pgTable(
  "tracking_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    shipmentId: uuid("shipment_id")
      .notNull()
      .references(() => shipments.id, { onDelete: "restrict" }),

    status: text("status")
      .$type<
        | "confirmed"
        | "scheduled"
        | "assigned"
        | "picked_up"
        | "in_transit"
        | "delivered"
        | "exception"
      >()
      .notNull(),

    description: text("description").notNull(),

    location: text("location"),
    city: text("city"),
    state: text("state"),
    country: text("country"),

    isPublic: boolean("is_public").notNull().default(true),

    createdByUserId: text("created_by_user_id")
      .references(() => users.id, { onDelete: "set null" }),

    eventAt: timestamp("event_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("tracking_events_shipment_idx").on(table.shipmentId),
    index("tracking_events_event_at_idx").on(table.eventAt),
  ]
);

export const proofOfDeliveries = pgTable(
  "proof_of_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    shipmentId: uuid("shipment_id")
      .notNull()
      .references(() => shipments.id, { onDelete: "restrict" }),

    uploadedByUserId: text("uploaded_by_user_id")
      .references(() => users.id, { onDelete: "set null" }),

    recipientName: text("recipient_name").notNull(),
    recipientPhone: text("recipient_phone"),

    // Cloudinary URLs for delivery photos.
    photoUrls: jsonb("photo_urls").$type<string[]>().default([]),

    signatureUrl: text("signature_url"),
    deliveryNotes: text("delivery_notes"),

    deliveredAt: timestamp("delivered_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("proof_of_deliveries_shipment_unique").on(
      table.shipmentId
    ),
  ]
);
