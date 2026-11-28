import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

async function testSchema() {
  console.log("\n--- Checking quote constraint ---");

  const constraints = await sql`
    SELECT conname, contype
    FROM pg_constraint
    WHERE conrelid = 'quotes'::regclass
      AND conname = 'quotes_request_type_profile_check'
  `;

  console.log(constraints);

  console.log("\n--- Checking dispatch indexes ---");

  const indexes = await sql`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE tablename = 'dispatch_assignments'
      AND indexname IN (
        'dispatch_one_active_shipment',
        'dispatch_one_active_driver',
        'dispatch_one_active_vehicle'
      )
    ORDER BY indexname
  `;

  console.log(indexes);

  if (constraints.length !== 1) {
    throw new Error("Quote profile constraint is missing.");
  }

  if (indexes.length !== 3) {
    throw new Error("One or more dispatch indexes are missing.");
  }

  console.log("\nDatabase schema verification passed!");
}

testSchema().catch((error) => {
  console.error("Database schema verification failed:", error);
  process.exit(1);
});