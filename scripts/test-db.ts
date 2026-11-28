import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL_POOLED!);

async function testConnection() {
  try {
    const result = await sql`SELECT NOW() AS current_time`;
    console.log("Database connected successfully!");
    console.log(result);
  } catch (error) {
    console.error("Database connection failed:", error);
    process.exit(1);
  }
}

testConnection();