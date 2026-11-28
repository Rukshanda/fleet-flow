import {
  pgTable,
  text,
  boolean,
  timestamp,
  uuid,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export type UserRole =
  | "owner"
  | "dispatcher"
  | "driver"
  | "shipper"
  | "broker";

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),

    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("emailVerified").notNull().default(false),
    image: text("image"),

    role: text("role")
      .$type<UserRole>()
      .notNull()
      .default("shipper"),

    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    index("users_role_idx").on(table.role),
  ]
);