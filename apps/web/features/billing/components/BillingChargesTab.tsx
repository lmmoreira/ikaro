'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  BillingChargeHistoryItemDto,
  BillingChargesResponse,
  BillingSummaryReadyResponse,
} from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { SectionCard } from '@/shared/components/ui/section-card';
import { BILLING_CHARGES_PAGE_SIZE, useBillingCharges } from '../hooks/useBillingCharges';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import type { BillingFormatters } from '../model/billing-format';
import {
  useRegisterTabAction,
  type BillingTabAction,
  type BillingTabActionChange,
} from '../model/billing-tab-action';
import { buildBillingView, type BillingChargesEmpty } from '../model/billing-view-model';
import { ChargeStatusBadge } from './BillingStatusBadge';

interface BillingChargesTabProps {
  readonly summary: BillingSummaryReadyResponse;
  // False until the tab is first opened: each tab fetches lazily.
  readonly enabled: boolean;
  readonly onActionChange: BillingTabActionChange;
}

function ChargesSkeleton(): React.JSX.Element {
  return (
    <div className="space-y-3" aria-busy="true" data-testid="billing-charges-loading">
      {[0, 1, 2].map((row) => (
        <div key={row} className="h-12 animate-pulse rounded-md bg-gray-100" />
      ))}
    </div>
  );
}

// Reference and detail of a row (prototype `01-billing-active`): "Assinatura — outubro/2026" over
// "Pago em 08/10/2026 · Pix"; a recovery charge has no period ("Reativação — um mês").
function ChargeReference({
  charge,
  f,
}: Readonly<{ charge: BillingChargeHistoryItemDto; f: BillingFormatters }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges');
  const reference =
    charge.kind === 'PERIOD' && charge.periodStart !== null
      ? t('referencePeriod', { month: f.monthYear(charge.periodStart) })
      : t('referenceRecovery');
  const detail = (() => {
    if (charge.status !== 'PAID' || charge.paidAt === null) return t(`sub.${charge.status}`);
    if (charge.method === null) return t('sub.PAID_NO_METHOD', { date: f.instant(charge.paidAt) });
    return t('sub.PAID', {
      date: f.instant(charge.paidAt),
      method: t(`methods.${charge.method}`),
    });
  })();
  return (
    <div>
      <p className="font-medium text-gray-900">{reference}</p>
      <p className="text-[0.8125rem] text-gray-500">{detail}</p>
      {charge.status === 'PAID' && charge.receiptUrl !== null && (
        <a
          href={charge.receiptUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[0.8125rem] font-medium text-blue-700 underline-offset-4 hover:underline"
        >
          {t('receipt')}
        </a>
      )}
    </div>
  );
}

// Below `md` the rows are cards and the header row is hidden, which also removes it from the
// accessibility tree: each cell then carries its column name as screen-reader-only text. From `md`
// up the real `<th>` cells name the columns and these labels are hidden again.
function ColumnLabel({ children }: Readonly<{ children: string }>): React.JSX.Element {
  return <span className="sr-only md:hidden">{children}: </span>;
}

function ChargesTable({
  items,
  f,
}: Readonly<{ items: BillingChargeHistoryItemDto[]; f: BillingFormatters }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges.columns');
  return (
    <table className="w-full text-sm" data-testid="billing-charges-table">
      <thead className="hidden text-left text-xs uppercase text-gray-500 md:table-header-group">
        <tr>
          <th scope="col" className="pb-2 font-semibold">
            {t('due')}
          </th>
          <th scope="col" className="pb-2 font-semibold">
            {t('reference')}
          </th>
          <th scope="col" className="pb-2 text-right font-semibold">
            {t('amount')}
          </th>
          <th scope="col" className="pb-2 text-right font-semibold">
            {t('status')}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {items.map((charge) => (
          <tr
            key={charge.id}
            className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3 md:table-row"
            data-testid="billing-charge-row"
          >
            <td className="font-medium text-gray-900 md:py-3 md:pr-4">
              <ColumnLabel>{t('due')}</ColumnLabel>
              {f.day(charge.dueDate)}
            </td>
            <td className="order-last w-full md:order-none md:table-cell md:w-auto md:py-3 md:pr-4">
              <ColumnLabel>{t('reference')}</ColumnLabel>
              <ChargeReference charge={charge} f={f} />
            </td>
            <td className="text-right text-gray-900 md:py-3">
              <ColumnLabel>{t('amount')}</ColumnLabel>
              {f.money(charge.amountMinor)}
            </td>
            <td className="text-right md:py-3">
              <ColumnLabel>{t('status')}</ColumnLabel>
              <ChargeStatusBadge status={charge.status} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ChargesPager({
  pagination,
  page,
  loading,
  onPage,
}: Readonly<{
  pagination: BillingChargesResponse['pagination'];
  page: number;
  // The next page is still loading: the buttons wait, so a quick second click cannot run past the end.
  loading: boolean;
  onPage: (page: number) => void;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges');
  const from = pagination.offset + 1;
  const to = Math.min(pagination.offset + BILLING_CHARGES_PAGE_SIZE, pagination.total);
  return (
    <nav
      aria-label={t('pagerLabel')}
      className="flex items-center justify-between gap-3 pt-2"
      data-testid="billing-charges-pager"
    >
      <p className="text-[0.8125rem] text-gray-500">
        {t('pager', { from, to, total: pagination.total })}
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          {t('previous')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || !pagination.hasMore}
          onClick={() => onPage(page + 1)}
        >
          {t('next')}
        </Button>
      </div>
    </nav>
  );
}

function EmptyCharges({
  kind,
  summary,
  f,
}: Readonly<{
  kind: BillingChargesEmpty;
  summary: BillingSummaryReadyResponse;
  f: BillingFormatters;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges.empty');
  const date = summary.nextInvoiceIssuesAt === null ? '' : f.day(summary.nextInvoiceIssuesAt);
  return (
    <p className="text-sm text-gray-600" data-testid="billing-charges-empty">
      {t(kind, { date })}
    </p>
  );
}

// A failed refresh keeps the rows on screen, which may be out of date: say so, with a retry, the way
// the Resumo does, so a new charge or a receipt is not hidden by a silent network failure.
function ChargesRefreshError({ onRetry }: Readonly<{ onRetry: () => void }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges');
  const tPage = useTranslations('dashboard.billing.page');
  return (
    <FeedbackMessage
      title={t('refreshErrorTitle')}
      onRetry={onRetry}
      retryLabel={tPage('retry')}
      testId="billing-charges-refresh-error"
    >
      {t('refreshErrorBody')}
    </FeedbackMessage>
  );
}

// The history (UC-117): every charge, newest first, five to a page. Read-only: a payment is made
// from the Resumo, and refunds and disputes are handled at the payment provider.
export function BillingChargesTab({
  summary,
  enabled,
  onActionChange,
}: BillingChargesTabProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges');
  const tPage = useTranslations('dashboard.billing.page');
  const [page, setPage] = useState(1);
  const query = useBillingCharges(page, enabled);
  const f = useBillingFormatters(summary.currency, summary.timezone);
  const empty = useMemo(() => buildBillingView(summary).chargesEmpty, [summary]);

  const hint = t('readOnlyHint');
  const action = useMemo<BillingTabAction>(
    () => ({ buttons: [], hint, feedback: null, dirty: false }),
    [hint],
  );
  useRegisterTabAction(onActionChange, action);

  const data = query.data;
  let body: React.JSX.Element;
  if (query.isError && !data) {
    body = (
      <FeedbackMessage
        title={t('loadErrorTitle')}
        onRetry={() => void query.refetch()}
        retryLabel={tPage('retry')}
        testId="billing-charges-error"
      >
        {t('loadErrorBody')}
      </FeedbackMessage>
    );
  } else if (!data) {
    body = <ChargesSkeleton />;
  } else if (data.pagination.total === 0) {
    body = <EmptyCharges kind={empty} summary={summary} f={f} />;
  } else {
    body = (
      <>
        <ChargesTable items={data.items} f={f} />
        <ChargesPager
          pagination={data.pagination}
          page={page}
          loading={query.isPlaceholderData}
          onPage={setPage}
        />
        <p className="text-[0.8125rem] text-gray-500">{t('footnote')}</p>
      </>
    );
  }

  return (
    <div data-testid="billing-tab-cobrancas">
      <SectionCard title={t('title')} size="compact">
        <p className="text-sm text-gray-600">{t('subtitle')}</p>
        {query.isError && data !== undefined && (
          <ChargesRefreshError onRetry={() => void query.refetch()} />
        )}
        {body}
      </SectionCard>
    </div>
  );
}
