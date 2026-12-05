import type { BillingPlanChangeDto, BillingPlanFeatureDto } from '@ikaro/types';

// What a change does to the monthly total, read from the catalog's prices (the server answers only the
// new total, which prices the plan at the period start the change applies from). An ADD adds the
// tier's price, a REMOVE takes the held tier's price off, a TIER_CHANGE is the difference, each priced
// at the day the change applies: an announced list price that starts on or before it already counts.
// `null` when a price is unknown, so the line shows no amount rather than a wrong one.
export function changeDeltaMinor(
  change: BillingPlanChangeDto,
  features: readonly BillingPlanFeatureDto[],
): number | null {
  const feature = features.find((entry) => entry.featureKey === change.featureKey);
  const price = (tier: BillingPlanChangeDto['toTier']): number | null => {
    const entry = feature?.tiers.find((candidate) => candidate.tier === tier);
    const announced = entry?.upcoming;
    if (
      announced !== undefined &&
      change.effectiveFrom !== null &&
      announced.effectiveFrom <= change.effectiveFrom
    ) {
      return announced.amountMinor;
    }
    return entry?.unitPriceMinor ?? null;
  };

  const to = price(change.toTier);
  const from = price(change.fromTier);
  switch (change.kind) {
    case 'ADD':
      return to;
    case 'REMOVE':
      return from === null ? null : -from;
    case 'TIER_CHANGE':
      return to === null || from === null ? null : to - from;
  }
}

// How the line says when the change starts. A date is the day it takes effect; no date is the moment
// of the reactivation payment (a payment-based suspension, UC-136 A14), which is not a date at all.
export type ChangeTiming = 'DATED' | 'AT_PAYMENT';

export function changeTiming(change: BillingPlanChangeDto): ChangeTiming {
  return change.effectiveFrom === null ? 'AT_PAYMENT' : 'DATED';
}
