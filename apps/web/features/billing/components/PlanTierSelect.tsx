'use client';

import { useTranslations } from 'next-intl';
import type { BillingPlanTierDto, ChatbotTier } from '@ikaro/types';
import { Radio } from '@/shared/components/ui/radio';
import { cn } from '@/shared/utils/cn';
import type { BillingFormatters } from '../model/billing-format';

interface PlanTierSelectProps {
  readonly tiers: readonly BillingPlanTierDto[];
  readonly value: BillingPlanTierDto['tier'];
  readonly disabled: boolean;
  readonly f: BillingFormatters;
  readonly onChange: (tier: ChatbotTier) => void;
}

// The chatbot's level (Básico / Plus): one radio per tier with its own price. A tier with no price on
// sale for the country is shown and cannot be chosen (UC-136 A6). A native radio group, so the arrow
// keys move between the tiers.
export function PlanTierSelect({
  tiers,
  value,
  disabled,
  f,
  onChange,
}: PlanTierSelectProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  return (
    <fieldset className="flex flex-wrap gap-2.5 border-t border-slate-200 pt-3.5">
      <legend className="sr-only">{t('plan.tier.groupLabel')}</legend>
      {tiers.flatMap(({ tier, unitPriceMinor, available }) => {
        if (tier === 'STANDARD') return [];
        const chosen = value === tier;
        return [
          <label
            key={tier}
            className={cn(
              'flex min-w-[10rem] flex-1 cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-xl border p-3 text-sm',
              chosen ? 'border-blue-500 bg-accent' : 'border-slate-200',
              (disabled || !available) && 'cursor-not-allowed opacity-60',
            )}
          >
            <Radio
              name="billing-plan-chatbot-tier"
              value={tier}
              checked={chosen}
              disabled={disabled || !available}
              onChange={() => onChange(tier)}
              data-testid="billing-plan-tier"
              data-tier={tier}
            />
            <span className="font-semibold text-gray-900">{t(`tiers.${tier}`)}</span>
            <small className="basis-full pl-6 text-gray-500">
              {available && unitPriceMinor !== null
                ? t(`plan.tier.${tier}`, { amount: f.money(unitPriceMinor) })
                : t('plan.price.unavailable')}
            </small>
          </label>,
        ];
      })}
    </fieldset>
  );
}
