'use client';

import { useTranslations } from 'next-intl';
import type { FeatureKey, PublicPriceItemDto, PublicPricesOfferedResponse } from '@ikaro/types';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { brandedSkeletonStyle } from '@/shared/components/hotsite/branded-surface-style';
import { useBillingFormatters } from '../../hooks/useBillingFormatters';
import { useFeatureLabel } from '../../hooks/useFeatureLabel';
import type { PublicPricesState } from '../../hooks/usePublicPrices';
import type { BillingFormatters } from '../../model/billing-format';

// The public list prices (UC-128). Names come from `useFeatureLabel`, the descriptions and the price
// wording from the same `dashboard.billing` entries the Billing plan tab uses, and money from
// `createBillingFormatters` in the response's own currency: no second copy of any of them. The
// supported country is the backend's (`SIGNUP_SUPPORTED_COUNTRIES`): the page asks for Brazil and
// shows what comes back. Monthly prices only (annual billing is a later milestone).

interface FeatureRow {
  readonly featureKey: FeatureKey;
  readonly tiers: readonly PublicPriceItemDto[];
}

// One row per feature, in the order the API lists them; a feature with several tiers (the chatbot)
// keeps them together.
function groupByFeature(items: readonly PublicPriceItemDto[]): FeatureRow[] {
  const rows = new Map<FeatureKey, PublicPriceItemDto[]>();
  for (const item of items) rows.set(item.featureKey, [...(rows.get(item.featureKey) ?? []), item]);
  return [...rows].map(([featureKey, tiers]) => ({ featureKey, tiers }));
}

function PriceLines({
  row,
  f,
}: {
  readonly row: FeatureRow;
  readonly f: BillingFormatters;
}): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  const multi = row.tiers.length > 1;
  const cheapest = Math.min(...row.tiers.map((tier) => tier.amountMinor));
  const key = multi ? 'plan.price.startingAt' : 'plan.price.perMonth';
  return (
    <>
      <span className="font-bold" data-testid="trial-price" data-feature={row.featureKey}>
        {t(key, { amount: f.money(cheapest) })}
      </span>
      {multi &&
        row.tiers.map((tier) => (
          <span key={tier.tier} className="block text-[0.8125rem] opacity-70">
            {t(`tiers.${tier.tier}`)}: {f.money(tier.amountMinor)}
          </span>
        ))}
      {row.tiers.map(
        (tier) =>
          tier.upcoming && (
            <span
              key={`upcoming-${tier.tier}`}
              data-testid="trial-upcoming"
              data-feature={row.featureKey}
              data-tier={tier.tier}
              className="block text-[0.8125rem] opacity-70"
            >
              {t('plan.price.upcoming', {
                date: f.day(tier.upcoming.effectiveFrom),
                amount: f.money(tier.upcoming.amountMinor),
              })}
            </span>
          ),
      )}
    </>
  );
}

function PriceRows({
  prices,
}: {
  readonly prices: PublicPricesOfferedResponse;
}): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  const label = useFeatureLabel();
  const f = useBillingFormatters(prices.currency, 'UTC');
  return (
    <tbody>
      {groupByFeature(prices.items).map((row) => (
        <tr
          key={row.featureKey}
          style={{ borderBottom: '1px solid var(--ba-secondary)' }}
          data-testid="trial-price-row"
          data-feature={row.featureKey}
        >
          <td className="py-3 pr-4 align-top">
            <span className="font-semibold">{label(row.featureKey, 'STANDARD', 'row')}</span>
            <span className="block text-[0.8125rem] opacity-70">
              {t(`plan.descriptions.${row.featureKey}`)}
            </span>
          </td>
          <td className="py-3 text-right align-top">
            <PriceLines row={row} f={f} />
          </td>
        </tr>
      ))}
    </tbody>
  );
}

function PriceSkeleton({ label }: { readonly label: string }): React.JSX.Element {
  return (
    <div aria-busy="true" aria-label={label} data-testid="trial-prices-loading">
      {[0, 1, 2, 3, 4].map((index) => (
        <div
          key={index}
          className="mb-3 h-12"
          style={{ ...brandedSkeletonStyle, borderRadius: 'var(--ba-radius)' }}
        />
      ))}
    </div>
  );
}

export function TrialPriceTable({
  state,
}: {
  readonly state: PublicPricesState;
}): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.details');
  if (state.status === 'loading') return <PriceSkeleton label={t('loading')} />;
  if (state.status === 'error') {
    return (
      <BrandedFeedbackMessage
        testId="trial-prices-error"
        title={t('error.title')}
        onRetry={state.retry}
        retryLabel={t('error.retry')}
      >
        {t('error.body')}
      </BrandedFeedbackMessage>
    );
  }
  const { prices } = state;
  return (
    <div data-testid="trial-prices">
      <table className="w-full text-left">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--ba-secondary)' }}>
            <th className="py-2 text-xs font-bold uppercase tracking-wide opacity-70">
              {t('columns.feature')}
            </th>
            <th className="py-2 text-right text-xs font-bold uppercase tracking-wide opacity-70">
              {t('columns.price')}
            </th>
          </tr>
        </thead>
        <PriceRows prices={prices} />
      </table>
      <p className="mt-2.5 text-[0.8125rem] opacity-70">
        {t(prices.taxBehavior === 'INCLUSIVE' ? 'taxInclusive' : 'taxExclusive')}
      </p>
    </div>
  );
}
