import assert from "node:assert/strict";
import test from "node:test";

import { calculateRefundablePaymentBalances } from "../lib/refund-accounting";

test("succeeded payment is fully refundable when no reservations exist", () => {
  const balances = calculateRefundablePaymentBalances([
    {
      id: "payment-1",
      status: "succeeded",
      amountCents: 12_345,
      currency: "usd",
      metadata: null,
    },
  ], []);

  assert.equal(balances[0].remainingCents, 12_345);
});

test("pending and succeeded refunds reserve, while failed and canceled refunds do not", () => {
  const balances = calculateRefundablePaymentBalances([
    {
      id: "payment-1",
      status: "succeeded",
      amountCents: 10_000,
      currency: "usd",
      metadata: null,
    },
  ], [
    { paymentId: "payment-1", amountCents: 2_000, status: "pending" },
    { paymentId: "payment-1", amountCents: 1_000, status: "succeeded" },
    { paymentId: "payment-1", amountCents: 9_000, status: "failed" },
    { paymentId: "payment-1", amountCents: 9_000, status: "canceled" },
  ]);

  assert.equal(balances[0].remainingCents, 7_000);
});

test("fully refunded payment has no remaining balance", () => {
  const balances = calculateRefundablePaymentBalances([
    {
      id: "payment-1",
      status: "refunded",
      amountCents: 10_000,
      currency: "usd",
      metadata: { stripeAmountRefunded: 10_000 },
    },
  ], []);

  assert.equal(balances.length, 0);
});

test("partial refund uses the larger refund representation without double subtraction", () => {
  const balances = calculateRefundablePaymentBalances([
    {
      id: "payment-1",
      status: "partially_refunded",
      amountCents: 10_000,
      currency: "usd",
      metadata: { stripeAmountRefunded: 3_000 },
    },
  ], [
    { paymentId: "payment-1", amountCents: 3_000, status: "succeeded" },
  ]);

  assert.equal(balances[0].remainingCents, 7_000);
});

test("multiple payments allocate independent balances", () => {
  const balances = calculateRefundablePaymentBalances([
    {
      id: "payment-1",
      status: "succeeded",
      amountCents: 10_000,
      currency: "usd",
      metadata: null,
    },
    {
      id: "payment-2",
      status: "partially_refunded",
      amountCents: 8_000,
      currency: "usd",
      metadata: { stripeAmountRefunded: 5_000 },
    },
  ], []);

  assert.equal(balances[0].remainingCents, 10_000);
  assert.equal(balances[1].remainingCents, 3_000);
});
