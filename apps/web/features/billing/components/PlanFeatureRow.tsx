'use client';

import { useTranslations } from 'next-intl';
import type {
  BillingFeatureInUseBlocker,
  BillingPlanFeatureDto,
  ChatbotTier,
  FeatureKey,
} from '@ikaro/types';
import { SwitchField } from '@/shared/components/ui/switch-field';
import { cn } from '@/shared/utils/cn';
import type { BillingFormatters } from '../model/billing-format';
import type { ScheduledChange } from '../model/plan-schedule';
import {
  canSwitchOn,
  cheapestTier,
  startingPriceMinor,
  type PlanTier,
} from '../model/plan-selection';
import { PlanRemovalBlockedNotice } from './PlanRemovalBlockedNotice';
import { PlanTierSelect } from './PlanTierSelect';

interface PlanFeatureRowProps {
  readonly feature: BillingPlanFeatureDto;
  // The tier the selection holds for this feature; `undefined` when it is off.
  readonly tier: PlanTier | undefined;
  // A read-only state or a save in flight: the row shows its value and cannot be changed.
  readonly locked: boolean;
  // The features this one needs that are off in the selection (only while this one is on).
  readonly unmet: readonly FeatureKey[];
  // The refusal of removing this feature because live commitments extend past the day it would end.
  readonly inUse: {
    readonly message: string;
    readonly blockers: readonly BillingFeatureInUseBlocker[];
  } | null;
  // What the saved plan already has scheduled for this feature (replaceable until its charge is paid).
  readonly scheduled: ScheduledChange | null;
  readonly f: BillingFormatters;
  readonly onToggle: () => void;
  readonly onTierChange: (tier: ChatbotTier) => void;
}

function PriceLines({
  feature,
  tier,
  f,
}: Readonly<{
  feature: BillingPlanFeatureDto;
  tier: PlanTier | undefined;
  f: BillingFormatters;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.plan.price');
  const price = startingPriceMinor(feature);
  const priceText = (() => {
    if (price === null) return t('unavailable');
    const key = feature.tiers.length > 1 ? 'startingAt' : 'perMonth';
    return t(key, { amount: f.money(price) });
  })();
  // The announced change of the tier the row is about: the selected one, else the one the "a partir
  // de" price above is the price of (the cheapest). Never another tier's amount under that row.
  const upcoming = (feature.tiers.find((entry) => entry.tier === tier) ?? cheapestTier(feature))
    ?.upcoming;
  return (
    <>
      <p className="font-semibold text-gray-900" data-testid="billing-plan-price">
        {priceText}
      </p>
      {upcoming !== undefined && (
        <p className="text-gray-500" data-testid="billing-plan-upcoming">
          {t('upcoming', {
            date: f.day(upcoming.effectiveFrom),
            amount: f.money(upcoming.amountMinor),
          })}
        </p>
      )}
    </>
  );
}

// One feature of the plan (UC-136): its switch, what it needs, its price from the catalog, a dated
// list-price change when one is announced, the chatbot's level and, after a refused removal, what
// blocks it. A feature with no price on sale for the country cannot be switched on (A6).
export function PlanFeatureRow({
  feature,
  tier,
  locked,
  unmet,
  inUse,
  scheduled,
  f,
  onToggle,
  onTierChange,
}: PlanFeatureRowProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  const { featureKey } = feature;
  const selected = tier !== undefined;
  const blockedOn = !selected && !canSwitchOn(feature);
  return (
    <div
      className="space-y-2.5 rounded-2xl border border-slate-200 p-3"
      data-testid="billing-plan-row"
      data-feature={featureKey}
    >
      <SwitchField
        checked={selected}
        onChange={onToggle}
        label={t(`features.${featureKey}`)}
        hint={t(`plan.descriptions.${featureKey}`)}
        disabled={locked || blockedOn}
        testId="billing-plan-switch"
      />
      <div className="space-y-0.5 px-1 text-sm">
        {feature.requires.length > 0 && (
          <p
            className={cn('text-gray-500', unmet.length > 0 && 'font-medium text-amber-800')}
            data-testid="billing-plan-requires"
          >
            {t('plan.requires', {
              features: feature.requires.map((key) => t(`features.${key}`)).join(', '),
            })}
          </p>
        )}
        <PriceLines feature={feature} tier={tier} f={f} />
        {scheduled !== null && (
          <p className="text-gray-600" data-testid="billing-plan-scheduled-note">
            {t(`plan.scheduledNote.${scheduled.kind}`, {
              date: f.day(scheduled.date),
              tier: scheduled.kind === 'END' ? '' : t(`tiers.${scheduled.tier}`),
              from: scheduled.kind === 'TIER' ? t(`tiers.${scheduled.from}`) : '',
            })}
          </p>
        )}
      </div>
      {selected && feature.tiers.length > 1 && (
        <PlanTierSelect
          tiers={feature.tiers}
          value={tier}
          disabled={locked}
          f={f}
          onChange={onTierChange}
        />
      )}
      {inUse !== null && (
        <PlanRemovalBlockedNotice message={inUse.message} blockers={inUse.blockers} f={f} />
      )}
    </div>
  );
}
