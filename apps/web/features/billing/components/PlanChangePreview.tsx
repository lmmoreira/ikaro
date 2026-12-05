'use client';

import { useTranslations } from 'next-intl';
import type {
  BillingPlanChangeDto,
  BillingPlanFeatureDto,
  BillingPlanPreviewResponse,
  FeatureKey,
} from '@ikaro/types';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { SectionCard } from '@/shared/components/ui/section-card';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import type { BillingFormatters } from '../model/billing-format';
import { changeLineText, type BillingTranslator } from '../model/plan-change-text';
import { changeDeltaMinor } from '../model/plan-changes';
import { describePlanFailure, isRetryablePlanFailure } from '../model/plan-errors';
import type { SelectionIssues } from '../model/plan-selection';

interface PlanChangePreviewProps {
  readonly features: readonly BillingPlanFeatureDto[];
  readonly issues: SelectionIssues;
  readonly dirty: boolean;
  // The answer for exactly the selection on screen; `null` while it is on its way or was refused.
  readonly quote: BillingPlanPreviewResponse | null;
  readonly isLoading: boolean;
  // Why the quote could not be had: a refusal of the server (its own message) or a failure to ask.
  readonly error: Error | null;
  readonly onRetry: () => void;
  // The going-forward total of the plan as it is saved (`GET /billing/plan` `totalMinor`).
  readonly savedTotalMinor: number | null;
  // The trial plan is not confirmed: a change is described by what the first charge includes.
  readonly trial: boolean;
  readonly f: BillingFormatters;
}

// What a change adds to the monthly total ("+ R$ 40,00"), or nothing when it does not move it.
function deltaLabel(
  t: BillingTranslator,
  delta: number | null,
  f: BillingFormatters,
): string | null {
  if (delta === null || delta === 0) return null;
  const key = delta > 0 ? 'plan.changes.deltaUp' : 'plan.changes.deltaDown';
  return t(key, { amount: f.money(Math.abs(delta)) });
}

function ChangeLine({
  change,
  features,
  trial,
  f,
}: Readonly<{
  change: BillingPlanChangeDto;
  features: readonly BillingPlanFeatureDto[];
  trial: boolean;
  f: BillingFormatters;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  const text = changeLineText(t, change, trial, f);
  const deltaText = deltaLabel(t, changeDeltaMinor(change, features), f);
  return (
    <li
      className="flex items-start justify-between gap-3 text-sm"
      data-testid="billing-plan-change"
      data-feature={change.featureKey}
    >
      <span>
        <strong className="font-semibold text-gray-900">
          {t(`features.${change.featureKey}`)}
        </strong>
        <span className="block text-gray-600">{text}</span>
      </span>
      {deltaText !== null && <span className="shrink-0 text-gray-700">{deltaText}</span>}
    </li>
  );
}

function missingList(issues: SelectionIssues): [FeatureKey, readonly FeatureKey[]][] {
  return Object.entries(issues.missing) as [FeatureKey, readonly FeatureKey[]][];
}

// The saved total is the card's own (its last line), so the body never takes it.
type PreviewBodyProps = Omit<PlanChangePreviewProps, 'savedTotalMinor'>;

function PreviewBody(props: PreviewBodyProps): React.JSX.Element {
  const { features, issues, dirty, quote, isLoading, error, onRetry, trial, f } = props;
  const t = useTranslations('dashboard.billing');
  const locale = useResolvedLocale();
  if (issues.empty) {
    return (
      <p className="text-sm font-medium text-amber-800" data-testid="billing-plan-changes-empty">
        {t('plan.changes.empty')}
      </p>
    );
  }
  const unmet = missingList(issues);
  if (unmet.length > 0) {
    return (
      <ul className="space-y-1 text-sm font-medium text-amber-800">
        {unmet.map(([feature, requires]) => (
          <li key={feature} data-testid="billing-plan-unmet" data-feature={feature}>
            {t('plan.changes.unmet', {
              feature: t(`features.${feature}`),
              requires: requires.map((key) => t(`features.${key}`)).join(', '),
            })}
          </li>
        ))}
      </ul>
    );
  }
  if (!dirty) return <p className="text-sm text-gray-600">{t('plan.changes.none')}</p>;
  if (error !== null) {
    // A refusal of the server (a price that is gone, a dependency) says its own reason and is not worth
    // asking again; only a failure to ask (the network, a gateway) offers the retry.
    const failure = describePlanFailure(error, locale, f.day);
    const retryable = isRetryablePlanFailure(error);
    return (
      <FeedbackMessage
        title={t('plan.changes.errorTitle')}
        onRetry={retryable ? onRetry : undefined}
        retryLabel={retryable ? t('page.retry') : undefined}
        testId="billing-plan-preview-error"
      >
        {failure.message ?? t('plan.changes.errorBody')}
      </FeedbackMessage>
    );
  }
  if (isLoading || quote === null) {
    return (
      <p className="text-sm text-gray-500" aria-busy="true" data-testid="billing-plan-loading">
        {t('plan.changes.loading')}
      </p>
    );
  }
  return (
    <>
      <ul className="space-y-2.5">
        {quote.changes.map((change) => (
          <ChangeLine
            key={change.featureKey}
            change={change}
            features={features}
            trial={trial}
            f={f}
          />
        ))}
      </ul>
      {quote.deferredBecauseNextInvoicePaid && (
        <p className="text-sm text-gray-600" data-testid="billing-plan-deferred">
          {t('plan.changes.deferred')}
        </p>
      )}
    </>
  );
}

// The "Alterações" card (UC-136, prototype `08`): what each change does and when, and the new monthly
// total as the last line. The total is the quote's for a changed selection, the saved plan's for an
// untouched one, and "—" while a quote is on its way, so a previous selection's total is never shown.
export function PlanChangePreview(props: PlanChangePreviewProps): React.JSX.Element {
  const { quote, dirty, savedTotalMinor, f } = props;
  const t = useTranslations('dashboard.billing');
  const total = dirty ? (quote?.newTotalMinor ?? null) : savedTotalMinor;
  const showPrevious =
    quote !== null && savedTotalMinor !== null && savedTotalMinor !== quote.newTotalMinor;
  return (
    <div data-testid="billing-plan-changes">
      <SectionCard title={t('plan.changes.title')} size="compact">
        <PreviewBody
          features={props.features}
          issues={props.issues}
          dirty={dirty}
          quote={quote}
          isLoading={props.isLoading}
          error={props.error}
          onRetry={props.onRetry}
          trial={props.trial}
          f={f}
        />
        <div className="flex items-baseline justify-between border-t border-slate-200 pt-3 text-sm">
          <span className="font-semibold text-gray-900">{t('plan.changes.total')}</span>
          <span data-testid="billing-plan-total" className="text-right">
            <strong className="text-base text-gray-900">
              {total === null ? '—' : f.money(total)}
            </strong>
            {showPrevious && savedTotalMinor !== null && (
              <small className="ml-2 text-gray-500">
                {t('plan.changes.previous', { amount: f.money(savedTotalMinor) })}
              </small>
            )}
          </span>
        </div>
      </SectionCard>
    </div>
  );
}
