
import type { CancellationPolicySnapshot } from "@/db/schema/freight";

type CancellationInitiator = "customer" | "company";

type CalculateCancellationRefundInput = {
  pickupDate: Date | null;
  pickupTimezone: string;
  totalPaidCents: number;
  cancellationInitiatedBy: CancellationInitiator;
  policySnapshot: CancellationPolicySnapshot;
  now?: Date;
};

type CancellationRefundResult = {
  requiresManualReview: boolean;
  reviewReason: string | null;
  daysBeforePickup: number | null;
  refundPercentage: number | null;
  totalPaidCents: number;
  suggestedRefundCents: number | null;
  cancellationFeeCents: number | null;
};

function getLocalDateOrdinal(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);

  return Math.floor(
    Date.UTC(year, month - 1, day) / 86_400_000
  );
}

export function calculateCancellationRefund({
  pickupDate,
  pickupTimezone,
  totalPaidCents,
  cancellationInitiatedBy,
  policySnapshot,
  now = new Date(),
}: CalculateCancellationRefundInput): CancellationRefundResult {
  if (
    !Number.isSafeInteger(totalPaidCents) ||
    totalPaidCents < 0
  ) {
    throw new Error("Invalid total paid amount.");
  }

  if (!Number.isFinite(now.getTime())) {
    return {
      requiresManualReview: true,
      reviewReason: "invalid_cancellation_date",
      daysBeforePickup: null,
      refundPercentage: null,
      totalPaidCents,
      suggestedRefundCents: null,
      cancellationFeeCents: null,
    };
  }

  if (pickupDate !== null && !Number.isFinite(pickupDate.getTime())) {
    return {
      requiresManualReview: true,
      reviewReason: "invalid_pickup_date",
      daysBeforePickup: null,
      refundPercentage: null,
      totalPaidCents,
      suggestedRefundCents: null,
      cancellationFeeCents: null,
    };
  }

  if (!["customer", "company"].includes(cancellationInitiatedBy)) {
    throw new Error("Invalid cancellation initiator.");
  }

  // Company-initiated cancellations receive the policy's full refund.
  if (cancellationInitiatedBy === "company") {
    const refundPercentage =
      policySnapshot.ownerCancellationRefundPercentage;

    const suggestedRefundCents = Math.round(
      (totalPaidCents * refundPercentage) / 100
    );

    return {
      requiresManualReview: false,
      reviewReason: null,
      daysBeforePickup: null,
      refundPercentage,
      totalPaidCents,
      suggestedRefundCents,
      cancellationFeeCents: totalPaidCents - suggestedRefundCents,
    };
  }

  // A customer cancellation cannot be calculated reliably without
  // a scheduled pickup date. Do not guess.
  if (!pickupDate) {
    return {
      requiresManualReview: true,
      reviewReason: "pickup_date_missing",
      daysBeforePickup: null,
      refundPercentage: null,
      totalPaidCents,
      suggestedRefundCents: null,
      cancellationFeeCents: null,
    };
  }

  let daysBeforePickup: number;

  try {
    const pickupDay = getLocalDateOrdinal(
      pickupDate,
      pickupTimezone
    );

    const cancellationDay = getLocalDateOrdinal(
      now,
      pickupTimezone
    );

    daysBeforePickup = pickupDay - cancellationDay;
  } catch {
    return {
      requiresManualReview: true,
      reviewReason: "invalid_pickup_timezone",
      daysBeforePickup: null,
      refundPercentage: null,
      totalPaidCents,
      suggestedRefundCents: null,
      cancellationFeeCents: null,
    };
  }

  const tiers = [...policySnapshot.customerCancellationTiers]
    .sort(
      (a, b) =>
        b.minimumDaysBeforePickup - a.minimumDaysBeforePickup
    );

  if (
    tiers.length === 0 ||
    tiers.some(
      (tier) =>
        !Number.isInteger(tier.minimumDaysBeforePickup) ||
        tier.minimumDaysBeforePickup < 0 ||
        !Number.isFinite(tier.refundPercentage) ||
        tier.refundPercentage < 0 ||
        tier.refundPercentage > 100
    )
  ) {
    throw new Error("Invalid cancellation policy snapshot.");
  }

  const eligibleDaysBeforePickup = Math.max(0, daysBeforePickup);

  const applicableTier = tiers.find(
    (tier) => eligibleDaysBeforePickup >= tier.minimumDaysBeforePickup
  );

  if (!applicableTier) {
    throw new Error("No applicable cancellation policy tier found.");
  }

  const refundPercentage = applicableTier.refundPercentage;

  const suggestedRefundCents = Math.round(
    (totalPaidCents * refundPercentage) / 100
  );

  return {
    requiresManualReview: policySnapshot.requiresOwnerApproval,
    reviewReason: null,
    daysBeforePickup,
    refundPercentage,
    totalPaidCents,
    suggestedRefundCents,
    cancellationFeeCents: totalPaidCents - suggestedRefundCents,
  };
}
