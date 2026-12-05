import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingPlanSaveResponse } from '@ikaro/types';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import type { BillingFormatters } from '../model/billing-format';
import { describePlanFailure, type PlanInUse } from '../model/plan-errors';

interface Outcome {
  readonly feedback: FeedbackModel;
  readonly addressRequired: boolean;
  readonly inUse: PlanInUse | null;
}

type PaneT = (key: string, values?: Record<string, string | number>) => string;

// The confirmation of a save: when the changes apply and the new total, "confirmed" for the trial's
// first save, a deferral note when the next invoice was already paid, and the way to pay only when a
// charge is open (the summary is re-read, never patched from this answer).
function savedFeedback(
  t: PaneT,
  f: BillingFormatters,
  result: BillingPlanSaveResponse,
  confirmed: boolean,
): FeedbackModel {
  const amount = f.money(result.newTotalMinor);
  let body = t('savedBodyAtPayment', { amount });
  if (confirmed) body = t('confirmedBody', { amount });
  else if (result.effectiveFrom !== null) {
    body = t('savedBodyDated', { date: f.day(result.effectiveFrom), amount });
  }
  if (result.deferredBecauseNextInvoicePaid) body = `${body} ${t('deferred')}`;
  return {
    variant: 'success',
    title: confirmed ? t('confirmedTitle') : t('savedTitle'),
    body,
    ...(result.openCharge === null ? {} : { hint: t('openChargeHint') }),
    testId: 'billing-plan-feedback',
  };
}

// What the pane says after a save (UC-136): the confirmation, or the refusal with the reason from the
// error catalog. A failure with no problem code at all (the network, a gateway) is the generic "could
// not save": the selection is kept either way, and any edit clears the message.
export function usePlanOutcome(f: BillingFormatters) {
  const t = useTranslations('dashboard.billing.plan.pane');
  const locale = useResolvedLocale();
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const showSaved = useCallback(
    (result: BillingPlanSaveResponse, confirmed: boolean) =>
      setOutcome({
        feedback: savedFeedback(t, f, result, confirmed),
        addressRequired: false,
        inUse: null,
      }),
    [f, t],
  );

  const showFailed = useCallback(
    (error: unknown) => {
      const failure = describePlanFailure(error, locale, f.day);
      const body = failure.message ?? t('failedBody');
      setOutcome({
        feedback: {
          variant: 'error',
          title: t('failedTitle'),
          body,
          testId: 'billing-plan-feedback',
        },
        addressRequired: failure.addressRequired,
        inUse: failure.inUse,
      });
    },
    [f, locale, t],
  );

  const clear = useCallback(() => setOutcome(null), []);
  return {
    feedback: outcome?.feedback ?? null,
    addressRequired: outcome?.addressRequired ?? false,
    inUse: outcome?.inUse ?? null,
    showSaved,
    showFailed,
    clear,
  };
}
