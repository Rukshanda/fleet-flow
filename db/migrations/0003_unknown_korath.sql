ALTER TABLE "quotes" ADD CONSTRAINT "quotes_request_type_profile_check" CHECK (
  (
    "quotes"."request_type" = 'shipper_quote'
    AND "quotes"."broker_profile_id" IS NULL
  )
  OR
  (
    "quotes"."request_type" = 'broker_load'
    AND "quotes"."shipper_profile_id" IS NULL
  )
);