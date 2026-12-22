import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { Notice } from '@/shared/components/ui/notice';
import { useFeatureLabel } from '../hooks/useFeatureLabel';
import type { BillingFormatters } from '../model/billing-format';
import type { BillingTab } from '../model/billing-tabs';
import type { BillingView } from '../model/billing-view-model';
import { AddressRequiredNotice } from './AddressRequiredNotice';

interface NoticeProps {
  readonly summary: BillingSummaryReadyResponse;
  readonly view: BillingView;
  readonly f: BillingFormatters;
  // The tab's `useNow()`: it moves on every minute and when the page becomes visible again, so a
  // countdown follows a date change on a page left open, and a notice reads the same `now` per render.
  readonly now: Date;
}

interface BillingSummaryNoticesProps extends NoticeProps {
  // Opens a tab: the address notice leads to the Dados tab.
  readonly onSelectTab?: (tab: BillingTab) => void;
}

// A payment lifts a suspension for non-payment, a reversal and a cancel; an operator suspension is
// lifted only by the operator, so the line "your account works again once paid" is not drawn for it.
function paymentLiftsSuspension(summary: BillingSummaryReadyResponse): boolean {
  return summary.status === 'SUSPENDED' && summary.suspensionReason !== 'OPERATOR';
}

// The payment the manager already made and the state of the open charge's link (prototypes 01i, 01j and
// 01o). Once the page stopped waiting for the confirmation it says it is still processing, in the same
// calm tone: the API has no failure signal, so a payment that did not go through looks the same.
function ChargeLinkNotices({ summary, view }: Pick<NoticeProps, 'summary' | 'view'>) {
  const t = useTranslations('dashboard.billing.summary');
  const tPay = useTranslations('dashboard.billing.pay');
  if (view.paymentWindowEnded) {
    return (
      <Notice
        variant="info"
        title={tPay('stillProcessingTitle')}
        testId="billing-notice-still-processing"
      >
        {tPay('stillProcessingBody')}
      </Notice>
    );
  }
  if (view.paymentPending) {
    return (
      <Notice variant="info" title={t('pendingTitle')} testId="billing-notice-pending">
        <p>{t('pendingBody')}</p>
        {paymentLiftsSuspension(summary) && <p>{t('pendingSuspended')}</p>}
        <p>{t('pendingBoleto')}</p>
      </Notice>
    );
  }
  if (view.linkState === 'EXPIRED') {
    return (
      <Notice variant="warning" title={t('linkExpiredTitle')} testId="billing-notice-link-expired">
        {t('linkExpiredBody')}
      </Notice>
    );
  }
  if (view.linkState === 'PREPARING' && !view.linkNeedsAddress) {
    return (
      <Notice variant="info" testId="billing-notice-link-preparing">
        {t('linkPreparing')}
      </Notice>
    );
  }
  return null;
}

// The days left of the trial. The trial ends at an instant (`trialEndsAt` is the tenant-local midnight
// that closes it, and the backend's `hasTrialEnded` flips when that instant is reached), so it is
// compared as an instant before any calendar-day count: a trial past its end (still `TRIALING` for up
// to 24 hours, or 3 business days while a boleto is pending) says it has ended for the whole local day
// of that midnight, never "termina hoje" and never a negative count.
function TrialCountdown({ summary, f, now }: Pick<NoticeProps, 'summary' | 'f' | 'now'>) {
  const t = useTranslations('dashboard.billing.summary');
  if (summary.trialEndsAt === null) return null;
  if (now.getTime() >= new Date(summary.trialEndsAt).getTime()) {
    return <Notice variant="warning" title={t('trialEnded')} testId="billing-notice-trial" />;
  }
  const days = f.daysUntil(summary.trialEndsAt, now);
  return (
    <Notice variant="info" title={t('trialCountdown', { days })} testId="billing-notice-trial">
      {t('trialNoCard')}
    </Notice>
  );
}

// Plan not confirmed asks for it; once an invoice is open (the automatic one) the ask is over and the
// invoice is what the manager sees. A confirmed plan says when the first charge is generated.
function PlanConfirmationNotices({ summary, view, f }: Omit<NoticeProps, 'now'>) {
  const t = useTranslations('dashboard.billing.summary');
  const askToConfirm =
    summary.planConfirmationRequired &&
    summary.planConfirmationFallbackAt !== null &&
    summary.openCharge === null;
  const confirmed =
    view.state === 'TRIAL_CONFIRMED' &&
    summary.nextInvoiceIssuesAt !== null &&
    summary.totalMinor !== null;
  return (
    <>
      {askToConfirm && summary.planConfirmationFallbackAt !== null && (
        <Notice
          variant="warning"
          title={t('confirmPlanTitle')}
          testId="billing-notice-confirm-plan"
        >
          {t('confirmPlanBody', { date: f.day(summary.planConfirmationFallbackAt) })}
        </Notice>
      )}
      {confirmed && summary.nextInvoiceIssuesAt !== null && summary.totalMinor !== null && (
        <Notice
          variant="info"
          title={t('trialConfirmedTitle')}
          testId="billing-notice-plan-confirmed"
        >
          {t('trialConfirmedBody', {
            amount: f.money(summary.totalMinor),
            date: f.day(summary.nextInvoiceIssuesAt),
          })}
        </Notice>
      )}
    </>
  );
}

function TrialNotices(props: NoticeProps) {
  const t = useTranslations('dashboard.billing.summary');
  const { summary, f } = props;
  return (
    <>
      <TrialCountdown summary={summary} f={f} now={props.now} />
      <PlanConfirmationNotices summary={summary} view={props.view} f={f} />
      {summary.trialEndsAt !== null && summary.totalMinor !== null && !summary.firstChargePaid && (
        <Notice
          variant="neutral"
          title={t('firstChargeTitle')}
          testId="billing-notice-first-charge"
        >
          {t('firstChargeBody', {
            amount: f.money(summary.totalMinor),
            date: f.instant(summary.trialEndsAt),
          })}
        </Notice>
      )}
    </>
  );
}

function PastDueNotice({ summary, f, now }: Omit<NoticeProps, 'view'>) {
  const t = useTranslations('dashboard.billing.summary');
  const days = summary.suspendsAt === null ? 0 : Math.max(0, f.daysUntil(summary.suspendsAt, now));
  return (
    <Notice variant="warning" title={t('pastDueTitle', { days })} testId="billing-notice-past-due">
      {t('pastDueBody')}
    </Notice>
  );
}

function SuspendedNotices({ summary, view, f }: Omit<NoticeProps, 'now'>) {
  const t = useTranslations('dashboard.billing.summary');
  const reason = summary.suspensionReason ?? 'NON_PAYMENT';
  return (
    <Notice
      variant="warning"
      title={t(`suspendedTitle.${reason}`)}
      testId="billing-notice-suspended"
    >
      <p>{t(`suspendedBody.${reason}`)}</p>
      {summary.suspendedAt !== null && (
        <p>
          {t(reason === 'CANCELED' ? 'canceledOn' : 'suspendedOn', {
            date: f.instant(summary.suspendedAt),
          })}
        </p>
      )}
      {view.retention !== null && (
        <p data-testid="billing-retention">
          {view.retention.days === null
            ? t('retentionDiscard', { date: f.instant(view.retention.earliestAt) })
            : t('retention', {
                days: view.retention.days,
                date: f.instant(view.retention.earliestAt),
              })}
        </p>
      )}
    </Notice>
  );
}

// A scheduled cancel (UC-133). Until `cancelAt` the undo is free; from `cancelAt` until the status
// sweep suspends the account it is refused (UC-134 A7), so the body says the account is about to be
// suspended and offers no undo (the Resumo draws no reactivate button either).
function CancelingNotice({ summary, view, f }: Pick<NoticeProps, 'summary' | 'view' | 'f'>) {
  const t = useTranslations('dashboard.billing.summary');
  if (summary.cancelAt === null) return null;
  return (
    <Notice
      variant="neutral"
      title={t('canceling', { date: f.instant(summary.cancelAt) })}
      testId="billing-notice-canceling"
    >
      {view.cancelWindowEnded ? t('cancelingEndedBody') : t('cancelingBody')}
    </Notice>
  );
}

function StateNotices(props: NoticeProps) {
  const { view } = props;
  if (view.state === 'PAST_DUE') return <PastDueNotice {...props} />;
  if (view.badge === 'SUSPENDED') return <SuspendedNotices {...props} />;
  if (view.state === 'CANCELING') return <CancelingNotice {...props} />;
  if (view.badge === 'TRIAL') return <TrialNotices {...props} />;
  return null;
}

// Every announced change is listed: an operator can announce more than one feature's price.
function PriceChangeNotice({ summary, f }: Pick<NoticeProps, 'summary' | 'f'>) {
  const t = useTranslations('dashboard.billing.summary');
  const featureLabel = useFeatureLabel();
  if (summary.upcomingPriceChanges.length === 0) return null;
  return (
    <Notice variant="info" title={t('priceChangeTitle')} testId="billing-notice-price-change">
      {summary.upcomingPriceChanges.map((change) => (
        <p key={`${change.featureKey}-${change.tier}-${change.effectiveFrom}`}>
          {t('priceChangeBody', {
            feature: featureLabel(change.featureKey, change.tier, 'sentence'),
            current: f.money(change.currentAmountMinor),
            next: f.money(change.newAmountMinor),
            date: f.day(change.effectiveFrom),
          })}
        </p>
      ))}
    </Notice>
  );
}

function FooterNotices({ summary, view, f }: Omit<NoticeProps, 'now'>) {
  const t = useTranslations('dashboard.billing.summary');
  const showNextInvoice =
    summary.openCharge === null &&
    summary.nextInvoiceIssuesAt !== null &&
    view.state !== 'EXEMPT' &&
    view.badge !== 'TRIAL';
  return (
    <>
      {showNextInvoice && summary.nextInvoiceIssuesAt !== null && (
        <Notice variant="neutral" testId="billing-notice-next-invoice">
          {t('nextInvoice', { date: f.day(summary.nextInvoiceIssuesAt) })}
        </Notice>
      )}
      {view.discardInterim && (
        <Notice variant="neutral" testId="billing-notice-discard">
          {t('discardInterim')}
        </Notice>
      )}
    </>
  );
}

export function BillingSummaryNotices(props: BillingSummaryNoticesProps): React.JSX.Element | null {
  if (props.view.state === 'EXEMPT') return null;
  return (
    <div className="space-y-3">
      {props.view.addressRequired && (
        <AddressRequiredNotice
          summary={props.summary}
          f={props.f}
          onFill={props.onSelectTab && (() => props.onSelectTab?.('details'))}
        />
      )}
      <ChargeLinkNotices summary={props.summary} view={props.view} />
      <StateNotices {...props} />
      <PriceChangeNotice summary={props.summary} f={props.f} />
      <FooterNotices summary={props.summary} view={props.view} f={props.f} />
    </div>
  );
}
