import { useTranslations } from 'next-intl';
import type {
  BillingSummaryItemDto,
  BillingSummaryReadyResponse,
  BillingUpcomingPriceChangeDto,
} from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { SectionCard } from '@/shared/components/ui/section-card';
import type { BillingFormatters } from '../model/billing-format';
import type { BillingStateKey, BillingView } from '../model/billing-view-model';
import type { BillingTab } from '../model/billing-tabs';
import { useFeatureLabel } from '../hooks/useFeatureLabel';
import { ChargeStatusBadge } from './BillingStatusBadge';

interface CardProps {
  readonly summary: BillingSummaryReadyResponse;
  readonly view: BillingView;
  readonly f: BillingFormatters;
}

function Row({
  label,
  children,
  testId,
}: Readonly<{ label: string; children: React.ReactNode; testId?: string }>): React.JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sm" data-testid={testId}>
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-right font-medium text-gray-900">{children}</dd>
    </div>
  );
}

type DateRowKey =
  'accessUntil' | 'trialEnd' | 'pastDueSince' | 'suspendedAt' | 'canceledAt' | 'nextDue';

// The date the status is waiting for: the trial end, the next due day, the last day of access, the
// day it went past due or the day it was suspended.
function dateRowOf(
  summary: BillingSummaryReadyResponse,
  state: BillingStateKey,
  f: BillingFormatters,
): { readonly labelKey: DateRowKey; readonly value: string } | null {
  if (state === 'ACTIVE_CANCELING' && summary.cancelAt !== null)
    return { labelKey: 'accessUntil', value: f.instant(summary.cancelAt) };
  if (summary.status === 'TRIALING' && summary.trialEndsAt !== null)
    return { labelKey: 'trialEnd', value: f.instant(summary.trialEndsAt) };
  if (summary.status === 'PAST_DUE' && summary.pastDueSince !== null)
    return { labelKey: 'pastDueSince', value: f.instant(summary.pastDueSince) };
  if (summary.status === 'SUSPENDED' && summary.suspendedAt !== null)
    return {
      labelKey: state === 'SUSPENDED_CANCELED' ? 'canceledAt' : 'suspendedAt',
      value: f.instant(summary.suspendedAt),
    };
  if (summary.status === 'ACTIVE' && summary.nextDueDate !== null)
    return { labelKey: 'nextDue', value: f.day(summary.nextDueDate) };
  return null;
}

export function SituationCard({
  summary,
  view,
  f,
  onSelectTab,
}: CardProps & { readonly onSelectTab: (tab: BillingTab) => void }): React.JSX.Element {
  const t = useTranslations('dashboard.billing.summary');
  const dateRow = dateRowOf(summary, view.state, f);
  return (
    <SectionCard title={t('situation')} size="compact">
      <dl className="space-y-3">
        <Row label={t('monthlyValue')} testId="billing-row-total">
          {summary.totalMinor === null ? t('priceUnavailable') : f.money(summary.totalMinor)}
        </Row>
        {dateRow !== null && (
          <Row label={t(dateRow.labelKey)} testId="billing-row-date">
            {dateRow.value}
          </Row>
        )}
        <Row label={t('autoBilling')} testId="billing-row-auto">
          <Button
            type="button"
            variant="link"
            size="inline"
            onClick={() => onSelectTab('automatica')}
          >
            {t('autoBillingSoon')}
          </Button>
        </Row>
      </dl>
    </SectionCard>
  );
}

function chargeTitleKey(charge: NonNullable<BillingSummaryReadyResponse['openCharge']>) {
  if (charge.kind === 'RECOVERY') return 'RECOVERY';
  return charge.status === 'OVERDUE' ? 'OVERDUE' : 'PERIOD';
}

// The open charge, or (a canceled suspension with no charge yet) what reactivating will charge.
export function OpenChargeCard({ summary, view, f }: CardProps): React.JSX.Element | null {
  const t = useTranslations('dashboard.billing.summary');
  const { openCharge } = summary;
  if (openCharge === null) {
    if (view.state !== 'SUSPENDED_CANCELED' || summary.totalMinor === null) return null;
    return (
      <SectionCard title={t('chargeTitle.RECOVERY')} size="compact">
        <p className="text-sm text-gray-700" data-testid="billing-reactivation-quote">
          {t('reactivationQuote', { amount: f.money(summary.totalMinor) })}
        </p>
      </SectionCard>
    );
  }
  return (
    <SectionCard title={t(`chargeTitle.${chargeTitleKey(openCharge)}`)} size="compact">
      <dl className="space-y-3" data-testid="billing-open-charge">
        <Row label={t('chargeAmount')}>{f.money(openCharge.amountMinor)}</Row>
        <Row label={t('chargeDue')}>{f.day(openCharge.dueDate)}</Row>
        <Row label={t('chargeStatus')}>
          <ChargeStatusBadge status={openCharge.status} />
        </Row>
      </dl>
      {openCharge.kind === 'RECOVERY' && (
        <p className="text-sm text-gray-600">{t('chargeRecoveryNote')}</p>
      )}
    </SectionCard>
  );
}

function ItemRow({
  item,
  change,
  f,
}: Readonly<{
  item: BillingSummaryItemDto;
  change: BillingUpcomingPriceChangeDto | undefined;
  f: BillingFormatters;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  const featureLabel = useFeatureLabel();
  return (
    <li
      className="flex items-baseline justify-between gap-4 text-sm"
      data-testid="billing-plan-item"
    >
      <span className="text-gray-900">{featureLabel(item.featureKey, item.tier, 'row')}</span>
      <span className="text-right text-gray-700">
        {item.unitPriceMinor === null ? (
          t('summary.priceUnavailable')
        ) : (
          <>
            {change ? (
              <>
                <span className="text-gray-400 line-through">{f.money(item.unitPriceMinor)}</span>{' '}
                {t('summary.priceChangeFrom', {
                  amount: f.money(change.newAmountMinor),
                  date: f.day(change.effectiveFrom),
                })}
              </>
            ) : (
              f.money(item.unitPriceMinor)
            )}
          </>
        )}
      </span>
    </li>
  );
}

// The plan the account holds (read-only here: it is changed on the Plano tab).
export function PlanCard({ summary, f }: Omit<CardProps, 'view'>): React.JSX.Element | null {
  const t = useTranslations('dashboard.billing.summary');
  if (summary.items.length === 0) return null;
  return (
    <SectionCard title={t('planTitle')} size="compact">
      <ul className="space-y-3">
        {summary.items.map((item) => (
          <ItemRow
            key={`${item.featureKey}-${item.tier}`}
            item={item}
            change={summary.upcomingPriceChanges.find(
              (c) => c.featureKey === item.featureKey && c.tier === item.tier,
            )}
            f={f}
          />
        ))}
      </ul>
      <div
        className="flex items-baseline justify-between gap-4 border-t border-gray-200 pt-3 text-sm font-semibold text-gray-900"
        data-testid="billing-plan-total"
      >
        <span>{t('planTotal')}</span>
        <span>
          {summary.totalMinor === null ? t('priceUnavailable') : f.money(summary.totalMinor)}
        </span>
      </div>
    </SectionCard>
  );
}
