import type { BillingPlanReadyResponse, FeatureKey } from '@ikaro/types';
import type { PlanTier } from './plan-selection';

// What the saved plan already has scheduled for one feature (UC-136, prototype `08g`): the row says it
// beside the switch, so the manager sees the current selection and the one that takes over, and that
// the scheduled one can still be replaced. A feature that is not scheduled has no note.
export type ScheduledChange =
  | { readonly kind: 'START'; readonly tier: PlanTier; readonly date: string }
  | {
      readonly kind: 'TIER';
      // The level in force today, so the row names both: the current one and the one that takes over.
      readonly from: PlanTier;
      readonly tier: PlanTier;
      readonly date: string;
    }
  | { readonly kind: 'END'; readonly date: string };

export function scheduledChangeOf(
  plan: BillingPlanReadyResponse,
  featureKey: FeatureKey,
): ScheduledChange | null {
  const item = plan.scheduled?.find((entry) => entry.featureKey === featureKey);
  if (item === undefined) return null;
  if (item.tier === null) return { kind: 'END', date: item.startsAt };
  const held = plan.current.find((entry) => entry.featureKey === featureKey);
  if (held === undefined) return { kind: 'START', tier: item.tier, date: item.startsAt };
  return { kind: 'TIER', from: held.tier, tier: item.tier, date: item.startsAt };
}
