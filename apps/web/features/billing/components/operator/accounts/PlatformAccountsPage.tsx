'use client';

import { useContext, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { TenantAccessStatus } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { ListCard, ListCardRows } from '@/shared/components/ui/list-card';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { FilterChip } from '@/shared/components/ui/filter-chip';
import { Pagination } from '@/shared/components/ui/pagination';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { useTenant } from '@/providers/tenant-provider';
import {
  ACCOUNT_FILTERS,
  OPERATOR_ACCOUNTS_PAGE_SIZE,
  useOperatorAccountCounts,
  useOperatorAccounts,
} from '../../../hooks/useOperatorAccounts';
import { GRACE_TIMEZONE } from '../../../model/account-actions';
import { createBillingFormatters } from '../../../model/billing-format';
import { isPurgeJobInFlight } from '../../../model/purge-job-state';
import { AccountRow } from './AccountRow';

type Filter = 'ALL' | TenantAccessStatus;

const DONE_ACTIONS = ['suspend', 'unsuspend', 'grace', 'exempt', 'clearExempt', 'delete'] as const;
type DoneAction = (typeof DONE_ACTIONS)[number];

function isDoneAction(value: string | null): value is DoneAction {
  return value !== null && (DONE_ACTIONS as readonly string[]).includes(value);
}

// What the action page that just finished says, carried in the URL (`?done=suspend&name=…`): the one
// success message of the section, shown above the list like the team list's.
function DoneMessage(): React.JSX.Element | null {
  const t = useTranslations('dashboard.platform.accounts.done');
  const params = useSearchParams();
  const { locale, dateFormat } = useContext(FormattingContext);
  const done = params.get('done');
  if (!isDoneAction(done)) return null;
  const until = params.get('until');
  const f = createBillingFormatters({
    locale,
    dateFormat,
    currency: 'BRL',
    timezone: GRACE_TIMEZONE,
  });
  return (
    <FeedbackMessage variant="success" title={t(`${done}.title`)} testId="accounts-done">
      {t(`${done}.body`, {
        name: params.get('name') ?? '',
        date: until === null || Number.isNaN(Date.parse(until)) ? '' : f.instant(until),
      })}
    </FeedbackMessage>
  );
}

function RowsSkeleton(): React.JSX.Element {
  return (
    <ListCardRows as="ul" aria-busy="true" data-testid="accounts-skeleton">
      {[0, 1, 2, 3].map((n) => (
        <li key={n} className="flex items-center gap-3 px-4 py-4">
          <div className="h-10 w-10 animate-pulse rounded-full bg-gray-100" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/3 animate-pulse rounded bg-gray-100" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-gray-100" />
          </div>
        </li>
      ))}
    </ListCardRows>
  );
}

// The accounts of every tenant (UC-111, UC-137), for the platform owner only. The filter and the page
// are client state: the list is read afresh on every visit, and a write elsewhere refreshes it.
export function PlatformAccountsPage(): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts');
  const { tenantId: ownTenantId } = useTenant();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [page, setPage] = useState(1);
  const query = useOperatorAccounts(
    filter === 'ALL' ? undefined : filter,
    (page - 1) * OPERATOR_ACCOUNTS_PAGE_SIZE,
  );
  const counts = useOperatorAccountCounts(
    query.data?.items.some((item) => isPurgeJobInFlight(item.purgeJob)) ?? false,
  );

  const choose = (next: Filter): void => {
    setFilter(next);
    setPage(1);
  };
  const total = query.data?.pagination.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / OPERATOR_ACCOUNTS_PAGE_SIZE));
  const label = (key: Filter): string =>
    counts[key] === undefined
      ? t(`filter.${key}`)
      : t('filter.withCount', { label: t(`filter.${key}`), count: counts[key] });

  return (
    <div className="space-y-4">
      <DoneMessage />
      <ListCard
        header={
          <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
            <legend className="sr-only">{t('filter.aria')}</legend>
            {(['ALL', ...ACCOUNT_FILTERS] as const).map((key) => (
              <FilterChip
                key={key}
                selected={filter === key}
                onClick={() => choose(key)}
                data-testid="accounts-filter"
                data-filter={key}
              >
                {label(key)}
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
                testId="accounts-load-error"
              >
                {t('loadErrorBody')}
              </FeedbackMessage>
            </div>
          ) : null}
          {!query.isError && query.data === undefined ? <RowsSkeleton /> : null}
          {query.data?.items.length === 0 ? (
            <div className="space-y-2 p-8 text-center" data-testid="accounts-empty">
              <p className="text-sm font-semibold text-gray-900">{t(`empty.title.${filter}`)}</p>
              <p className="text-sm text-gray-500">{t(`empty.body.${filter}`)}</p>
              {filter === 'ALL' ? null : (
                <Button type="button" variant="link" onClick={() => choose('ALL')}>
                  {t('empty.clear')}
                </Button>
              )}
            </div>
          ) : null}
          {query.data !== undefined && query.data.items.length > 0 ? (
            <ListCardRows as="ul" data-testid="accounts-list">
              {query.data.items.map((account, index) => (
                <AccountRow
                  key={account.tenantId}
                  account={account}
                  index={index}
                  ownTenantId={ownTenantId}
                />
              ))}
            </ListCardRows>
          ) : null}
        </>
      </ListCard>

      {totalPages > 1 ? (
        <Pagination
          page={page}
          totalPages={totalPages}
          ariaLabel={t('pagination.aria')}
          previousLabel={t('pagination.previous')}
          nextLabel={t('pagination.next')}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}
