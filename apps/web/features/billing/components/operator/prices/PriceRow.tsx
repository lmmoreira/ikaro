'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BillingOperatorPriceDto } from '@ikaro/types';
import { Badge } from '@/shared/components/ui/badge';
import { InitialsAvatar, type AvatarTone } from '@/shared/components/ui/initials-avatar';
import { useFeatureLabel } from '../../../hooks/useFeatureLabel';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';

// The avatar colour follows the feature, so a feature keeps its colour whichever country is shown.
const AVATAR_TONE: Readonly<Record<string, AvatarTone>> = {
  HOTSITE: 'blue',
  BOOKING: 'emerald',
  LOYALTY: 'amber',
  CHATBOT: 'violet',
  LEAD_FORM: 'rose',
};

interface PriceRowProps {
  readonly price: BillingOperatorPriceDto;
  readonly countryCode: string;
  readonly formatters: OperatorFormatters;
}

export function priceBasePath(price: BillingOperatorPriceDto, countryCode: string): string {
  return `/dashboard/platform/prices/${price.featureKey}/${countryCode}/${price.tier}`;
}

export function PriceRow({
  price,
  countryCode,
  formatters,
}: Readonly<PriceRowProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices');
  const tiers = useTranslations('dashboard.billing.tiers');
  const featureLabel = useFeatureLabel();
  const name = featureLabel(price.featureKey, 'STANDARD', 'row');
  const base = priceBasePath(price, countryCode);

  return (
    <li
      data-testid="price-row"
      data-feature={price.featureKey}
      data-tier={price.tier}
      className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <InitialsAvatar name={name} tone={AVATAR_TONE[price.featureKey] ?? 'slate'} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">{name}</p>
          <p className="text-[0.8125rem] text-gray-600">
            {t('rowDetail', { tier: tiers(price.tier), key: price.featureKey })}
          </p>
          {price.upcoming === null ? null : (
            <p className="text-xs text-gray-500" data-testid="price-upcoming">
              {t('upcoming', {
                amount: formatters.money(price.upcoming.amountMinor),
                date: formatters.day(price.upcoming.effectiveFrom),
              })}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
        <span className="text-sm font-semibold text-gray-900" data-testid="price-amount">
          {price.amountMinor === null ? t('noCurrent') : formatters.money(price.amountMinor)}
        </span>
        <Badge variant={price.selectable ? 'success' : 'slate'} data-testid="price-offered">
          {price.selectable ? t('offered') : t('notOffered')}
        </Badge>
        <Link
          href={`${base}/schedule`}
          data-testid="price-action-schedule"
          className="text-[0.8125rem] font-semibold text-blue-600 hover:underline"
        >
          {t('schedule.action')}
        </Link>
        {price.selectable ? (
          <Link
            href={`${base}/unselect`}
            data-testid="price-action-unselect"
            className="text-[0.8125rem] font-semibold text-blue-600 hover:underline"
          >
            {t('unselect.action')}
          </Link>
        ) : null}
      </div>
    </li>
  );
}
