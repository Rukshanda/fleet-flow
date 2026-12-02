export type RefundablePayment = {
  id: string;
  status:
    | "pending"
    | "processing"
    | "succeeded"
    | "failed"
    | "expired"
    | "canceled"
    | "refunded"
    | "partially_refunded";
  amountCents: number;
  currency: string;
  metadata: Record<string, unknown> | null;
};

export type ExistingRefund = {
  paymentId: string;
  amountCents: number;
  status: "pending" | "succeeded" | "failed" | "canceled";
};

export type RefundablePaymentBalance = {
  payment: RefundablePayment;
  remainingCents: number;
};

export function calculateRefundablePaymentBalances(
  payments: RefundablePayment[],
  existingRefunds: ExistingRefund[]
): RefundablePaymentBalance[] {
  const reservationsByPayment = new Map<string, number>();

  for (const refund of existingRefunds) {
    if (refund.status !== "pending" && refund.status !== "succeeded") {
      continue;
    }

    if (
      !Number.isSafeInteger(refund.amountCents) ||
      refund.amountCents < 0
    ) {
      throw new Error("Invalid existing refund amount.");
    }

    reservationsByPayment.set(
      refund.paymentId,
      (reservationsByPayment.get(refund.paymentId) ?? 0) +
        refund.amountCents
    );
  }

  return payments.flatMap((payment) => {
    if (
      !Number.isSafeInteger(payment.amountCents) ||
      payment.amountCents < 0
    ) {
      throw new Error("Invalid payment amount.");
    }

    if (
      payment.status !== "succeeded" &&
      payment.status !== "partially_refunded"
    ) {
      return [];
    }

    const stripeRefundedCents =
      payment.status === "partially_refunded"
        ? payment.metadata?.stripeAmountRefunded
        : undefined;

    const normalizedStripeRefund =
      typeof stripeRefundedCents === "number" &&
      Number.isSafeInteger(stripeRefundedCents) &&
      stripeRefundedCents >= 0
        ? stripeRefundedCents
        : null;

    const recordedRefundCents =
      reservationsByPayment.get(payment.id) ?? 0;

    let consumedCents: number;

    if (payment.status === "partially_refunded") {
      if (recordedRefundCents > 0) {
        consumedCents = Math.max(
          recordedRefundCents,
          normalizedStripeRefund ?? 0
        );
      } else if (normalizedStripeRefund !== null) {
        consumedCents = normalizedStripeRefund;
      } else {
        return [{
          payment,
          remainingCents: 0,
        }];
      }
    } else {
      consumedCents = Math.max(
        recordedRefundCents,
        normalizedStripeRefund ?? 0
      );
    }

    return [{
      payment,
      remainingCents: Math.max(
        0,
        Math.min(payment.amountCents, payment.amountCents - consumedCents)
      ),
    }];
  });
}
