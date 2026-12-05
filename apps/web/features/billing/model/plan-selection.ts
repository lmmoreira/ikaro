import type {
  BillingPlanFeatureDto,
  BillingPlanReadyResponse,
  BillingPlanSelectionRequest,
  BillingPlanTierDto,
  BillingSummaryReadyResponse,
  ChatbotTier,
  FeatureKey,
} from '@ikaro/types';

// The selection the Plano tab edits (UC-136): which features are in the plan and on which tier. It is
// the *going-forward* selection, the one that applies from the next paid period, so it starts from
// what is active now with what is scheduled applied on top. A feature that is not a key is off.
// Everything here is pure: the tab and its hooks only call it.
export type PlanTier = BillingPlanTierDto['tier'];
export type PlanSelection = Readonly<Partial<Record<FeatureKey, PlanTier>>>;

// `current` is what is active now (`endsAt` set while a removal or tier change is pending) and
// `scheduled` is every item that starts later (`tier: null` leaves the plan). The result is the plan
// the manager would have if nothing else were saved, so an edit is a difference from this.
export function baselineSelection(plan: BillingPlanReadyResponse): PlanSelection {
  const selection: Partial<Record<FeatureKey, PlanTier>> = {};
  for (const item of plan.current) selection[item.featureKey] = item.tier;
  for (const item of plan.scheduled ?? []) {
    if (item.tier === null) delete selection[item.featureKey];
    else selection[item.featureKey] = item.tier;
  }
  return selection;
}

// What a quote depends on besides the items: the server prices a selection against the subscription
// as it is now. The plan read carries what is active, what is scheduled, the total, the trial, whether
// it can be edited and the catalog (prices and availability of every tier); the summary carries the
// payment state that decides in which period a change lands (an open or paid charge, the next due
// date). The same items over another plan, catalog or payment state are another question and are
// quoted again. Equal inputs give equal strings.
export function planFingerprint(
  plan: BillingPlanReadyResponse,
  summary: BillingSummaryReadyResponse,
): string {
  return JSON.stringify([
    plan.current,
    plan.scheduled ?? null,
    plan.totalMinor,
    plan.trial,
    plan.readOnly,
    plan.features,
    [
      summary.status,
      summary.nextDueDate,
      summary.nextInvoiceIssuesAt,
      summary.openCharge?.id ?? null,
      summary.openCharge?.status ?? null,
    ],
  ]);
}

export function isSelected(selection: PlanSelection, featureKey: FeatureKey): boolean {
  return selection[featureKey] !== undefined;
}

export function selectionsEqual(a: PlanSelection, b: PlanSelection): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<FeatureKey>;
  return [...keys].every((key) => a[key] === b[key]);
}

// The request body, in the catalog's order so the same selection always serializes the same way (the
// preview query key is built from it).
export function toRequestBody(
  selection: PlanSelection,
  features: readonly BillingPlanFeatureDto[],
): BillingPlanSelectionRequest {
  return {
    items: features.flatMap(({ featureKey }) => {
      const tier = selection[featureKey];
      return tier === undefined ? [] : [{ featureKey, tier }];
    }),
  };
}

function firstAvailableTier(feature: BillingPlanFeatureDto): PlanTier | null {
  return feature.tiers.find((tier) => tier.available)?.tier ?? null;
}

// A feature with no tier on sale for the country cannot be switched on (UC-136 A6); one the plan
// already holds stays as it is, since an item the tenant holds is still priced.
export function canSwitchOn(feature: BillingPlanFeatureDto): boolean {
  return firstAvailableTier(feature) !== null;
}

export function toggleFeature(
  selection: PlanSelection,
  feature: BillingPlanFeatureDto,
): PlanSelection {
  if (selection[feature.featureKey] !== undefined) {
    const next = { ...selection };
    delete next[feature.featureKey];
    return next;
  }
  const tier = firstAvailableTier(feature);
  return tier === null ? selection : { ...selection, [feature.featureKey]: tier };
}

// The chatbot moves between its tiers only while it is in the plan, and only onto a tier that has a
// price on sale for the country (UC-136 A6).
export function setChatbotTier(
  selection: PlanSelection,
  tier: ChatbotTier,
  features: readonly BillingPlanFeatureDto[],
): PlanSelection {
  const chatbot = features.find((feature) => feature.featureKey === 'CHATBOT');
  const sold = chatbot?.tiers.some((entry) => entry.tier === tier && entry.available) ?? false;
  return selection.CHATBOT === undefined || !sold ? selection : { ...selection, CHATBOT: tier };
}

// What is wrong with the selection as a whole. `missing[F]` lists the features F needs that are off;
// `leaving[F]` lists the features that are on and need F, which is why F cannot go (UC-136 A1). The
// server validates the same graph (`BILLING_FEATURE_DEPENDENCY_UNMET` / `…_HAS_DEPENDENTS`); the page
// only avoids asking for a quote it knows will be refused.
export interface SelectionIssues {
  readonly missing: Readonly<Partial<Record<FeatureKey, readonly FeatureKey[]>>>;
  readonly leaving: Readonly<Partial<Record<FeatureKey, readonly FeatureKey[]>>>;
  readonly empty: boolean;
  readonly any: boolean;
}

export function selectionIssues(
  selection: PlanSelection,
  features: readonly BillingPlanFeatureDto[],
): SelectionIssues {
  const missing: Partial<Record<FeatureKey, FeatureKey[]>> = {};
  const leaving: Partial<Record<FeatureKey, FeatureKey[]>> = {};
  for (const feature of features) {
    if (!isSelected(selection, feature.featureKey)) continue;
    for (const required of feature.requires) {
      if (isSelected(selection, required)) continue;
      missing[feature.featureKey] = [...(missing[feature.featureKey] ?? []), required];
      leaving[required] = [...(leaving[required] ?? []), feature.featureKey];
    }
  }
  const empty = Object.keys(selection).length === 0;
  return { missing, leaving, empty, any: empty || Object.keys(missing).length > 0 };
}

// The lowest price a feature is sold at, shown as "A partir de" when the feature has more than one tier.
export function startingPriceMinor(feature: BillingPlanFeatureDto): number | null {
  return cheapestTier(feature)?.unitPriceMinor ?? null;
}

// The tier a feature is sold from: the cheapest one that has a price on sale.
export function cheapestTier(
  feature: BillingPlanFeatureDto,
): BillingPlanFeatureDto['tiers'][number] | undefined {
  return feature.tiers.reduce<BillingPlanFeatureDto['tiers'][number] | undefined>(
    (cheapest, tier) => {
      if (tier.unitPriceMinor === null) return cheapest;
      if (cheapest === undefined || (cheapest.unitPriceMinor ?? 0) > tier.unitPriceMinor) {
        return tier;
      }
      return cheapest;
    },
    undefined,
  );
}
