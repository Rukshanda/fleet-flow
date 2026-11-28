
import {
  pgTable,
  text,
  uuid,
  timestamp,
  boolean,
  numeric,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

import { users } from "./users";

export const driverProfiles = pgTable(
  "driver_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),

    licenseNumber: text("license_number").notNull(),
    licenseExpiry: timestamp("license_expiry"),
    licenseClass: text("license_class"),

    employmentStatus: text("employment_status")
      .$type<"active" | "inactive" | "on_leave" | "terminated">()
      .notNull()
      .default("active"),

    emergencyContactName: text("emergency_contact_name"),
    emergencyContactPhone: text("emergency_contact_phone"),

    notes: text("notes"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("driver_profiles_user_id_unique").on(table.userId),
    uniqueIndex("driver_profiles_license_unique").on(table.licenseNumber),
    index("driver_profiles_status_idx").on(table.employmentStatus),
  ]
);

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    registrationNumber: text("registration_number").notNull(),
    make: text("make").notNull(),
    model: text("model").notNull(),
    year: numeric("year", { precision: 4, scale: 0 }),

    vehicleType: text("vehicle_type").notNull(),
    equipmentType: text("equipment_type"),

    capacityWeight: numeric("capacity_weight", {
      precision: 12,
      scale: 2,
    }),

    capacityUnit: text("capacity_unit").default("kg"),

    status: text("status")
      .$type<"available" | "assigned" | "in_maintenance" | "inactive">()
      .notNull()
      .default("available"),

    vin: text("vin"),
    insuranceExpiry: timestamp("insurance_expiry"),
    registrationExpiry: timestamp("registration_expiry"),

    notes: text("notes"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("vehicles_registration_unique").on(table.registrationNumber),
    uniqueIndex("vehicles_vin_unique").on(table.vin),
    index("vehicles_status_idx").on(table.status),
    index("vehicles_type_idx").on(table.vehicleType),
  ]
);
