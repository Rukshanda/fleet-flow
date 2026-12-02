import assert from "node:assert/strict";
import test from "node:test";

import { calculateCancellationRefund } from "../lib/cancellation-policy";
import { DEFAULT_CANCELLATION_POLICY } from "../db/schema/freight";

function calculate(daysBeforePickup: number, timezone = "UTC") {
  const now = new Date("2026-11-29T12:00:00.000Z");
  const pickupDate = new Date(
    now.getTime() + daysBeforePickup * 86_400_000
  );

  return calculateCancellationRefund({
    pickupDate,
    pickupTimezone: timezone,
    totalPaidCents: 10_000,
    cancellationInitiatedBy: "customer",
    policySnapshot: DEFAULT_CANCELLATION_POLICY,
    now,
  });
}

test("14 calendar days refunds 100 percent", () => {
  const result = calculate(14);
  assert.equal(result.refundPercentage, 100);
  assert.equal(result.suggestedRefundCents, 10_000);
  assert.equal(result.cancellationFeeCents, 0);
});

test("7 calendar days refunds 50 percent", () => {
  const result = calculate(7);
  assert.equal(result.refundPercentage, 50);
  assert.equal(result.suggestedRefundCents, 5_000);
  assert.equal(result.cancellationFeeCents, 5_000);
});

test("6 calendar days refunds zero", () => {
  const result = calculate(6);
  assert.equal(result.refundPercentage, 0);
  assert.equal(result.suggestedRefundCents, 0);
  assert.equal(result.cancellationFeeCents, 10_000);
});

test("pickup today refunds zero", () => {
  const result = calculate(0);
  assert.equal(result.refundPercentage, 0);
  assert.equal(result.suggestedRefundCents, 0);
});

test("past pickup refunds zero without throwing", () => {
  const result = calculate(-3);
  assert.equal(result.daysBeforePickup, -3);
  assert.equal(result.refundPercentage, 0);
  assert.equal(result.suggestedRefundCents, 0);
});

test("uses local calendar dates across timezone boundaries", () => {
  const now = new Date("2026-11-29T23:30:00.000Z");
  const pickupDate = new Date("2026-12-13T12:00:00.000Z");

  const result = calculateCancellationRefund({
    pickupDate,
    pickupTimezone: "America/Los_Angeles",
    totalPaidCents: 10_000,
    cancellationInitiatedBy: "customer",
    policySnapshot: DEFAULT_CANCELLATION_POLICY,
    now,
  });

  assert.equal(result.daysBeforePickup, 14);
  assert.equal(result.refundPercentage, 100);
});

test("invalid pickup timezone requires manual review", () => {
  const result = calculate(14, "Not/A_Timezone");
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.reviewReason, "invalid_pickup_timezone");
  assert.equal(result.suggestedRefundCents, null);
});
