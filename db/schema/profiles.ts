import {
  pgTable,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { users } from "./users";

export const shipperProfiles = pgTable(
  "shipper_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    companyName: text("companyName").notNull(),
    phone: text("phone"),
    website: text("website"),
    address: text("address"),

    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("shipper_profiles_user_id_unique").on(table.userId),
  ]
);

export const brokerProfiles = pgTable(
  "broker_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    companyName: text("companyName").notNull(),
    phone: text("phone"),
    website: text("website"),
    address: text("address"),

    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("broker_profiles_user_id_unique").on(table.userId),
  ]
);