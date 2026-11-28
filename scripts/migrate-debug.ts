
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";

import * as schema from "../db/schema";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL!,
});

const db = drizzle({
  client: pool,
  schema,
});

async function main() {
  try {
    console.log("Starting database migrations...");

    await migrate(db, {
      migrationsFolder: "./db/migrations",
    });

    console.log("Migrations completed successfully.");
  } catch (error) {
    console.error("MIGRATION FAILED:");
    console.error(error);

    if (error instanceof Error && error.cause) {
      console.error("Underlying database error:");
      console.error(error.cause);
    }

    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
