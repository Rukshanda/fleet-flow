ALTER TABLE "payments"
ADD COLUMN IF NOT EXISTS "amount_cents" bigint;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "payments"
    WHERE "amount_cents" IS NULL
  ) THEN
    RAISE EXCEPTION
      'Some payments have NULL amount_cents. Backfill them before applying this migration.';
  END IF;
END $$;

ALTER TABLE "payments"
ALTER COLUMN "amount_cents" SET NOT NULL;