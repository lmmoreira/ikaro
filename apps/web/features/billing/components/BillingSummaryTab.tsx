'use client';

import { useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useNow } from '../hooks/useNow';
import { usePayCharge, type PayFailureState } from '../hooks/usePayCharge';
import { usePaymentConfirmationPolling } from '../hooks/usePaymentConfirmationPolling';
import { usePaymentReturn } from '../hooks/usePaymentReturn';
import {
  useReactivateSubscription,
  type ReactivateFailureState,
} from '../hooks/useReactivateSubscription';
import { buildSummaryButtons, type SummaryActionLabels } from '../model/billing-summary-actions';
import {
  useRegisterTabAction,
  type BillingTabAction,
  type BillingTabActionChange,
} from '../model/billing-tab-action';
import type { BillingTab } from '../model/billing-tabs';
import { buildBillingView, isCancelWindowEnded } from '../model/billing-view-model';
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
  const reactivate = t('reactivate');
  const cancel = t('cancel');
  const discard = t('discard');
  return useMemo(
    () => ({
      confirmPlan,
      talkToUs,
      pay,
      generateLink,
      retry,
      preparing,
      refresh,
      identity,
      reactivate,
      cancel,
      discard,
    }),
    [
      confirmPlan,
      talkToUs,
      pay,
      generateLink,
      retry,
      preparing,
      refresh,
      identity,
      reactivate,
      cancel,
      discard,
    ],
  );
}

// The pane message of the Resumo: the failure of the last "Reativar assinatura" (the newer action), else
// the failure of a payment-link call for the open charge. Each keeps its own title and test id.
function useSummaryFeedback(
  payFailure: PayFailureState | null,
  reactivateFailure: ReactivateFailureState | null,
  locale: ReturnType<typeof useResolvedLocale>,
): FeedbackModel | null {
  const tPay = useTranslations('dashboard.billing.pay');
  const tReactivate = useTranslations('dashboard.billing.reactivate');
  const payTitle = tPay('failureTitle');
  const reactivateTitle = tReactivate('failureTitle');
  return useMemo<FeedbackModel | null>(() => {
    if (reactivateFailure !== null) {
      return {
        variant: 'error',
        title: reactivateTitle,
        body: resolveErrorMessageFromApiError(reactivateFailure.error, locale),
        testId: 'billing-reactivate-feedback',
      };
    }
    if (payFailure === null) return null;
    return {
      variant: 'error',
      title: payTitle,
      body: resolveErrorMessageFromApiError(payFailure.error, locale),
      testId: 'billing-pay-feedback',
    };
  }, [payFailure, reactivateFailure, payTitle, reactivateTitle, locale]);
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
  const locale = useResolvedLocale();
  const labels = useSummaryActionLabels();
  const returned = usePaymentReturn();
  const wait = usePaymentConfirmationPolling({ summary, returned });
  const { confirming, windowEnded, refresh, refreshing } = wait;
  const now = useNow();
  // A boolean, not the clock: the view and the pane are rebuilt only when the undo window closes.
  const cancelWindowEnded = isCancelWindowEnded(summary.cancelAt, now);
  const view = useMemo(
    () => buildBillingView(summary, { confirming, windowEnded }, cancelWindowEnded),
    [summary, confirming, windowEnded, cancelWindowEnded],
  );
  const f = useBillingFormatters(summary.currency, summary.timezone);

  const openChargeId = summary.openCharge?.id ?? null;
  const { pay, isPending: payPending, failure: payFailure } = usePayCharge();
  const onPay = useCallback(() => {
    if (openChargeId !== null) pay(openChargeId);
  }, [openChargeId, pay]);
  // A failure belongs to the charge it was for; once another charge is open it is not shown.
  const failure = payFailure?.chargeId === openChargeId ? payFailure : null;
  // "Reativar assinatura" calls this same single `pay` for the recovery charge it opens.
  const {
    reactivate,
    isPending: reactivating,
    failure: reactivateFailure,
  } = useReactivateSubscription(pay);
  const onReactivate = useCallback(() => reactivate(), [reactivate]);
  const feedback = useSummaryFeedback(failure, reactivateFailure, locale);

  const offerIdentity =
    failure?.kind === 'ADDRESS_REQUIRED' || reactivateFailure?.kind === 'ADDRESS_REQUIRED';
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
        onReactivate,
        reactivatePending: reactivating || payPending,
      }),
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
      onReactivate,
      reactivating,
      feedback,
    ],
  );
  useRegisterTabAction(onActionChange, action);

  return (
    <div className="space-y-4" data-testid="billing-tab-summary" data-state={view.state}>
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
