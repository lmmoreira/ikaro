import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingPlanPreviewResponse, BillingPlanSaveResponse } from '@ikaro/types';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import type { SupportedLocale } from '@/shared/lib/i18n/get-messages';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import type { BillingFormatters } from '../model/billing-format';
import { changeLineText, type BillingTranslator } from '../model/plan-change-text';
import { describePlanFailure, isUnknownSaveOutcome, type PlanInUse } from '../model/plan-errors';

interface Outcome {
  readonly feedback: FeedbackModel;
  readonly addressRequired: boolean;
  readonly inUse: PlanInUse | null;
}

type PaneT = (key: string, values?: Record<string, string | number>) => string;

// The confirmation of a save: each change with when it applies (the lines of the quote the save was
// made against, since the save answer carries none) and the new total, "confirmed" for the trial's
// first save, a deferral note when the next invoice was already paid, and the way to pay only when a
// charge is open (the summary is re-read, never patched from this answer).
function savedFeedback(
  t: PaneT,
  billingT: BillingTranslator,
  f: BillingFormatters,
  result: BillingPlanSaveResponse,
  confirmed: boolean,
  quote: BillingPlanPreviewResponse | null,
): FeedbackModel {
  const amount = f.money(result.newTotalMinor);
  // The dates are the committed ones: a payment that landed while the invoice was being cancelled moves
  // the save to the following period (UC-136 A12), and a recovery charge paid during the save of a
  // payment suspension does the same (A14), so a date from the earlier quote, or its absence ("with
  // the payment"), may be out of date. With no committed date the quote's wording stands.
  const lines = (quote?.changes ?? []).map((quoted) => {
    const change =
      result.effectiveFrom === null ? quoted : { ...quoted, effectiveFrom: result.effectiveFrom };
    const feature = billingT(`features.${change.featureKey}`);
    return `${feature}: ${changeLineText(billingT, change, confirmed, f)}.`;
  });
  const total = confirmed ? t('confirmedBody', { amount }) : t('savedTotal', { amount });
  let body = [...lines, total].join(' ');
  if (result.deferredBecauseNextInvoicePaid) body = `${body} ${t('deferred')}`;
  return {
    variant: 'success',
    title: confirmed ? t('confirmedTitle') : t('savedTitle'),
    body,
    ...(result.openCharge === null ? {} : { hint: t('openChargeHint') }),
    testId: 'billing-plan-feedback',
  };
}

// The refusal of a save, with the reason from the error catalog. A failure with no problem code (the
// network, a gateway) is the generic "could not save", and it says "nothing changed" only when that is
// certain: after a lost response or a gateway timeout the plan may have been saved anyway.
function failedOutcome(
  t: PaneT,
  locale: SupportedLocale,
  f: BillingFormatters,
  error: unknown,
): Outcome {
  const failure = describePlanFailure(error, locale, f.day);
  // An unknown outcome (no answer, or any 5xx, coded or not) always says to check the plan: the code's
  // own message ("try again") would hide that the save may have committed.
  const body = isUnknownSaveOutcome(error)
    ? t('failedBodyUnknown')
    : (failure.message ?? t('failedBody'));
  return {
    feedback: {
      variant: 'error',
      title: t('failedTitle'),
      body,
      testId: 'billing-plan-feedback',
    },
    addressRequired: failure.addressRequired,
    inUse: failure.inUse,
  };
}

// What the pane says after a save (UC-136): the confirmation or the refusal. The selection is kept
// either way, and any edit clears the message.
export function usePlanOutcome(f: BillingFormatters) {
  const t = useTranslations('dashboard.billing.plan.pane');
  const billingT = useTranslations('dashboard.billing');
  const locale = useResolvedLocale();
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const showSaved = useCallback(
    (
      result: BillingPlanSaveResponse,
      confirmed: boolean,
      quote: BillingPlanPreviewResponse | null,
    ) =>
      setOutcome({
        feedback: savedFeedback(t, billingT, f, result, confirmed, quote),
        addressRequired: false,
        inUse: null,
      }),
    [billingT, f, t],
  );

  const showFailed = useCallback(
    (error: unknown) => setOutcome(failedOutcome(t, locale, f, error)),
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
