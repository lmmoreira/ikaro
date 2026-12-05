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
import type { BillingFormatters } from '../model/billing-format';
import { changeDeltaMinor, changeTiming } from '../model/plan-changes';
import type { SelectionIssues } from '../model/plan-selection';

interface PlanChangePreviewProps {
  readonly features: readonly BillingPlanFeatureDto[];
  readonly issues: SelectionIssues;
  readonly dirty: boolean;
  // The answer for exactly the selection on screen; `null` while it is on its way or was refused.
  readonly quote: BillingPlanPreviewResponse | null;
  readonly isLoading: boolean;
  readonly hasError: boolean;
  readonly onRetry: () => void;
  // The going-forward total of the plan as it is saved (`GET /billing/plan` `totalMinor`).
  readonly savedTotalMinor: number | null;
  // The trial plan is not confirmed: a change is described by what the first charge includes.
  readonly trial: boolean;
  readonly f: BillingFormatters;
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
  const kind = { ADD: 'add', REMOVE: 'remove', TIER_CHANGE: 'tierChange' }[change.kind];
  const dated = changeTiming(change) === 'DATED';
  const inTrial = trial && (change.kind === 'REMOVE' || dated);
  let timing: 'trial' | 'dated' | 'atPayment' = dated ? 'dated' : 'atPayment';
  if (inTrial) timing = 'trial';
  const tierName = (tier: BillingPlanChangeDto['toTier']): string =>
    tier === null ? '' : t(`tiers.${tier}`);
  const text = t(`plan.changes.line.${kind}.${timing}`, {
    date: change.effectiveFrom === null ? '' : f.day(change.effectiveFrom),
    from: tierName(change.fromTier),
    to: tierName(change.toTier),
  });
  const delta = changeDeltaMinor(change, features);
  const deltaText =
    delta === null || delta === 0
      ? null
      : t(delta > 0 ? 'plan.changes.deltaUp' : 'plan.changes.deltaDown', {
          amount: f.money(Math.abs(delta)),
        });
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

function PreviewBody(props: PlanChangePreviewProps): React.JSX.Element {
  const { features, issues, dirty, quote, isLoading, hasError, onRetry, trial, f } = props;
  const t = useTranslations('dashboard.billing');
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
  if (hasError) {
    return (
      <FeedbackMessage
        title={t('plan.changes.errorTitle')}
        onRetry={onRetry}
        retryLabel={t('page.retry')}
        testId="billing-plan-preview-error"
      >
        {t('plan.changes.errorBody')}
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
        <PreviewBody {...props} />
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
