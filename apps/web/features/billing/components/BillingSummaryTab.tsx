'use client';

import { useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useNow } from '../hooks/useNow';
import { usePayCharge } from '../hooks/usePayCharge';
import { usePaymentConfirmationPolling } from '../hooks/usePaymentConfirmationPolling';
import { usePaymentReturn } from '../hooks/usePaymentReturn';
import {
  buildSummaryButtons,
  summaryHintKey,
  type SummaryActionLabels,
} from '../model/billing-summary-actions';
import {
  useRegisterTabAction,
  type BillingTabAction,
  type BillingTabActionChange,
} from '../model/billing-tab-action';
import type { BillingTab } from '../model/billing-tabs';
import { buildBillingView } from '../model/billing-view-model';
import { BillingSummaryNotices } from './BillingSummaryNotices';
import { OpenChargeCard, PlanCard, SituationCard } from './BillingSummaryCards';

interface BillingSummaryTabProps {
  readonly summary: BillingSummaryReadyResponse;
  readonly onSelectTab: (tab: BillingTab) => void;
  readonly onActionChange: BillingTabActionChange;
  // The owner tenant's booking page, or `null` while its slug is not configured (S33).
  readonly talkToUsHref: string | null;
}

// The pane labels as one memoized object: the registration below is rebuilt only when a label changes
// (a language switch), never on every render.
function useSummaryActionLabels(): SummaryActionLabels {
  const t = useTranslations('dashboard.billing.actions');
  const tPay = useTranslations('dashboard.billing.pay');
  const confirmPlan = t('confirmPlan');
  const talkToUs = t('talkToUs');
  const pay = tPay('pay');
  const generateLink = tPay('generateLink');
  const retry = tPay('retry');
  const preparing = tPay('preparing');
  const refresh = tPay('refresh');
  const identity = tPay('identity');
  return useMemo(
    () => ({ confirmPlan, talkToUs, pay, generateLink, retry, preparing, refresh, identity }),
    [confirmPlan, talkToUs, pay, generateLink, retry, preparing, refresh, identity],
  );
}

// The Resumo (UC-117): what the account is, what is owed and what is held. Pure drawing over the
// summary: the state decisions live in `buildBillingView`, the buttons in `buildSummaryButtons`, and
// the payment (UC-119) in three hooks: the call that opens the hosted page, the report of the return
// and the bounded wait for the confirmation.
export function BillingSummaryTab({
  summary,
  onSelectTab,
  onActionChange,
  talkToUsHref,
}: BillingSummaryTabProps): React.JSX.Element {
  const tPay = useTranslations('dashboard.billing.pay');
  const locale = useResolvedLocale();
  const labels = useSummaryActionLabels();
  const returned = usePaymentReturn();
  const wait = usePaymentConfirmationPolling({ summary, returned });
  const { confirming, windowEnded, refresh, refreshing } = wait;
  const view = useMemo(
    () => buildBillingView(summary, { confirming, windowEnded }),
    [summary, confirming, windowEnded],
  );
  const f = useBillingFormatters(summary.currency, summary.timezone);
  const now = useNow();

  const openChargeId = summary.openCharge?.id ?? null;
  const { pay, isPending: payPending, failure: payFailure } = usePayCharge();
  const onPay = useCallback(() => {
    if (openChargeId !== null) pay(openChargeId);
  }, [openChargeId, pay]);
  // A failure belongs to the charge it was for; once another charge is open it is not shown.
  const failure = payFailure?.chargeId === openChargeId ? payFailure : null;
  const failureTitle = tPay('failureTitle');
  const feedback = useMemo<FeedbackModel | null>(
    () =>
      failure === null
        ? null
        : {
            variant: 'error',
            title: failureTitle,
            body: resolveErrorMessageFromApiError(failure.error, locale),
            testId: 'billing-pay-feedback',
          },
    [failure, failureTitle, locale],
  );

  const hintKey = summaryHintKey(view);
  const hint = hintKey === null ? null : tPay(`hint.${hintKey}`);
  const offerIdentity = failure?.kind === 'ADDRESS_REQUIRED';
  const action = useMemo<BillingTabAction>(
    () => ({
      buttons: buildSummaryButtons(view, {
        labels,
        onSelectTab,
        talkToUsHref,
        onPay,
        payPending,
        onRefresh: refresh,
        refreshing,
        offerIdentity,
      }),
      hint,
      feedback,
      dirty: false,
    }),
    [
      view,
      labels,
      onSelectTab,
      talkToUsHref,
      onPay,
      payPending,
      refresh,
      refreshing,
      offerIdentity,
      hint,
      feedback,
    ],
  );
  useRegisterTabAction(onActionChange, action);

  return (
    <div className="space-y-4" data-testid="billing-tab-resumo" data-state={view.state}>
      <BillingSummaryNotices
        summary={summary}
        view={view}
        f={f}
        now={now}
        onSelectTab={onSelectTab}
      />
      {view.state !== 'EXEMPT' && (
        <>
          <SituationCard summary={summary} view={view} f={f} onSelectTab={onSelectTab} />
          <OpenChargeCard summary={summary} view={view} f={f} />
          <PlanCard summary={summary} f={f} />
        </>
      )}
    </div>
  );
}
