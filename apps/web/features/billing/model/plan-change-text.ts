import type { BillingPlanChangeDto } from '@ikaro/types';
import type { BillingFormatters } from './billing-format';
import { changeTiming } from './plan-changes';

// A translator scoped to `dashboard.billing`, typed loosely so the model never depends on next-intl.
export type BillingTranslator = (key: string, values?: Record<string, string | number>) => string;

const KIND_KEY = { ADD: 'add', REMOVE: 'remove', TIER_CHANGE: 'tierChange' } as const;

// What one change does and when, in the words of the "Alterações" card (UC-136): a dated change says
// the day it applies, a suspended-for-payment one says "with the payment", and while the trial plan is
// unconfirmed a change is described by what the first charge includes. The pane's saved message reuses
// it, so a change reads the same before and after the save.
export function changeLineText(
  t: BillingTranslator,
  change: BillingPlanChangeDto,
  trial: boolean,
  f: BillingFormatters,
): string {
  const dated = changeTiming(change) === 'DATED';
  let timing: 'trial' | 'dated' | 'atPayment' = dated ? 'dated' : 'atPayment';
  if (trial && (change.kind === 'REMOVE' || dated)) timing = 'trial';
  const tierName = (tier: BillingPlanChangeDto['toTier']): string =>
    tier === null ? '' : t(`tiers.${tier}`);
  return t(`plan.changes.line.${KIND_KEY[change.kind]}.${timing}`, {
    date: change.effectiveFrom === null ? '' : f.day(change.effectiveFrom),
    from: tierName(change.fromTier),
    to: tierName(change.toTier),
  });
}
