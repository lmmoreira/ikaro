'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import {
  ListCard,
  ListCardEmpty,
  ListCardRows,
  ListCardSkeleton,
} from '@/shared/components/ui/list-card';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { FilterChip } from '@/shared/components/ui/filter-chip';
import { FloatingCreateButton } from '@/shared/components/ui/floating-create-button';
import { useOperatorFormatters } from '../../../hooks/useOperatorFormatters';
import { useOperatorPrices } from '../../../hooks/useOperatorPrices';
import {
  COUNTRY_CURRENCIES,
  PRICE_INCREASE_MIN_DAYS,
  currencyOfCountry,
} from '../../../model/price-change';
import { PriceRow } from './PriceRow';

const COUNTRIES = Object.keys(COUNTRY_CURRENCIES);
const DONE_KEYS = ['adjust', 'schedule', 'create', 'unselect'] as const;
type DoneKey = (typeof DONE_KEYS)[number];

function isDoneKey(value: string | null): value is DoneKey {
  return value !== null && (DONE_KEYS as readonly string[]).includes(value);
}

// What the page that just finished says, carried in the URL: the one success message of the section,
// above the list. Amounts arrive in minor units and dates as calendar days, and are written here in
// the currency of the country being shown.
function DoneMessage({ currency }: Readonly<{ currency: string }>): React.JSX.Element | null {
  const t = useTranslations('dashboard.platform.prices.done');
  const params = useSearchParams();
  const f = useOperatorFormatters(currency);
  const done = params.get('done');
  if (!isDoneKey(done)) return null;
  const amount = Number(params.get('amount'));
  const date = params.get('date');
  return (
    <FeedbackMessage variant="success" title={t(`${done}.title`)} testId="prices-done">
      {t(`${done}.body`, {
        name: params.get('name') ?? '',
        versions: params.get('versions') ?? '',
        tenants: params.get('tenants') ?? '',
        amount: Number.isFinite(amount) ? f.money(amount) : '',
        date: date !== null && /^\d{4}-\d{2}-\d{2}$/.test(date) ? f.day(date) : '',
      })}
    </FeedbackMessage>
  );
}

// The list prices of every country (UC-112), for the platform owner only. The country is a tab, never
// a currency switch inside one list; the list is read afresh on every visit.
export function PlatformPricesPage(): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices');
  const commonT = useTranslations('common');
  const params = useSearchParams();
  const fromUrl = params.get('country');
  const [country, setCountry] = useState(
    fromUrl !== null && COUNTRIES.includes(fromUrl) ? fromUrl : 'BR',
  );
  const query = useOperatorPrices(country);
  const currency = query.data?.currency ?? currencyOfCountry(country) ?? 'BRL';
  const formatters = useOperatorFormatters(currency);
  const countryQuery = `?country=${country}`;

  return (
    <div className="space-y-4">
      <DoneMessage currency={currency} />
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="text-sm text-gray-600">{t('intro', { days: PRICE_INCREASE_MIN_DAYS })}</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild data-testid="prices-adjust-all">
              <Link href={`/dashboard/platform/prices/adjust${countryQuery}`}>
                {t('adjust.action')}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <ListCard
        header={
          <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
            <legend className="sr-only">{t('country.aria')}</legend>
            {COUNTRIES.map((code) => (
              <FilterChip
                key={code}
                selected={country === code}
                onClick={() => setCountry(code)}
                data-testid="prices-country"
                data-country={code}
              >
                {t(`country.${code}`)}
              </FilterChip>
            ))}
          </fieldset>
        }
      >
        <>
          {query.isError ? (
            <div className="p-5">
              <FeedbackMessage
                title={t('loadErrorTitle')}
                onRetry={() => void query.refetch()}
                retryLabel={t('retry')}
                testId="prices-load-error"
              >
                {t('loadErrorBody')}
              </FeedbackMessage>
            </div>
          ) : null}
          {!query.isError && query.data === undefined ? (
            <ListCardSkeleton label={commonT('loading')} data-testid="prices-skeleton" />
          ) : null}
          {query.data?.items.length === 0 ? (
            <ListCardEmpty data-testid="prices-empty" title={t('empty')} />
          ) : null}
          {query.data !== undefined && query.data.items.length > 0 ? (
            <ListCardRows as="ul" data-testid="prices-list">
              {query.data.items.map((price) => (
                <PriceRow
                  key={`${price.featureKey}-${price.tier}-${price.cycle}`}
                  price={price}
                  countryCode={country}
                  formatters={formatters}
                />
              ))}
            </ListCardRows>
          ) : null}
        </>
      </ListCard>
      <FloatingCreateButton
        href={`/dashboard/platform/prices/new${countryQuery}`}
        label={t('new.action')}
      />
    </div>
  );
}
