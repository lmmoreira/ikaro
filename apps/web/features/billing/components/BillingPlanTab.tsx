'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingPlanReadyResponse, BillingSummaryReadyResponse } from '@ikaro/types';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { Notice } from '@/shared/components/ui/notice';
import { SectionCard } from '@/shared/components/ui/section-card';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useBillingPlan } from '../hooks/useBillingPlan';
import { usePlanEditor } from '../hooks/usePlanEditor';
import type { BillingFormatters } from '../model/billing-format';
import {
  useRegisterTabAction,
  type BillingTabAction,
  type BillingTabActionChange,
} from '../model/billing-tab-action';
import type { BillingTab } from '../model/billing-tabs';
import { scheduledChangeOf } from '../model/plan-schedule';
import { BillingProvisioning } from './BillingProvisioning';
import { ConfirmPlanPrompt } from './ConfirmPlanPrompt';
import { PlanChangePreview } from './PlanChangePreview';
import { PlanFeatureRow } from './PlanFeatureRow';

interface BillingPlanTabProps {
  readonly summary: BillingSummaryReadyResponse;
  // False until the tab is first opened: each tab fetches lazily.
  readonly enabled: boolean;
  readonly onActionChange: BillingTabActionChange;
  // Opens another tab (the missing billing address is fixed on Dados).
  readonly onSelectTab: (tab: BillingTab) => void;
}

interface PlanEditorProps extends Omit<BillingPlanTabProps, 'enabled'> {
  readonly plan: BillingPlanReadyResponse;
  readonly f: BillingFormatters;
}

function PlanSkeleton(): React.JSX.Element {
  return (
    <div className="space-y-3" aria-busy="true" data-testid="billing-plan-skeleton">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="h-20 animate-pulse rounded-2xl bg-gray-100" />
      ))}
    </div>
  );
}

// The notices above the rows: why the plan cannot change, or what the manager has to do with it.
function PlanNotices({
  plan,
  summary,
  readOnly,
  needsConfirm,
  f,
}: Readonly<{
  plan: BillingPlanReadyResponse;
  summary: BillingSummaryReadyResponse;
  readOnly: boolean;
  needsConfirm: boolean;
  f: BillingFormatters;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.plan.notice');
  const reason = plan.readOnly?.reason;
  const scheduledFrom = (plan.scheduled ?? [])
    .map((item) => item.startsAt)
    .sort((a, b) => a.localeCompare(b))[0];
  const paymentSuspended = summary.status === 'SUSPENDED' && plan.readOnly === null;
  return (
    <>
      {reason !== undefined && (
        <Notice
          variant="warning"
          title={t(`readOnly.${reason}.title`)}
          testId="billing-plan-read-only"
        >
          {reason !== 'EXEMPT' && <p>{t(`readOnly.${reason}.body`)}</p>}
        </Notice>
      )}
      {reason === undefined && summary.paymentConfirmationPending && (
        <Notice
          variant="info"
          title={t('paymentPending.title')}
          testId="billing-plan-payment-pending"
        >
          {/* "Reactivate the account" is only true while it is suspended (UC-117 A3). */}
          <p>
            {t(
              summary.status === 'SUSPENDED'
                ? 'paymentPending.bodySuspended'
                : 'paymentPending.body',
            )}
          </p>
        </Notice>
      )}
      {!readOnly && paymentSuspended && (
        <Notice
          variant="warning"
          title={t('paymentSuspended.title')}
          testId="billing-plan-payment-suspended"
        >
          <p>{t('paymentSuspended.body')}</p>
        </Notice>
      )}
      {!readOnly && needsConfirm && (
        <ConfirmPlanPrompt fallbackAt={summary.planConfirmationFallbackAt} f={f} />
      )}
      {!readOnly && !needsConfirm && scheduledFrom !== undefined && (
        <Notice variant="info" title={t('scheduled.title')} testId="billing-plan-scheduled">
          <p>{t('scheduled.body', { date: f.day(scheduledFrom) })}</p>
        </Notice>
      )}
    </>
  );
}

// The rows, the changes card and the pane registration: Salvar plano (Confirmar plano while the
// trial plan is unconfirmed) and Descartar alterações, disabled while there is nothing to discard.
function PlanEditor({
  plan,
  summary,
  f,
  onActionChange,
  onSelectTab,
}: PlanEditorProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.plan');
  const readOnly = plan.readOnly !== null || summary.paymentConfirmationPending;
  const editor = usePlanEditor({ plan, summary, readOnly, f });
  const { selection, issues, outcome, preview, needsConfirm, dirty, isPending } = editor;
  const { canSave, save, revert } = editor;
  const { addressRequired, feedback } = outcome;

  const action = useMemo<BillingTabAction | null>(() => {
    // A read-only plan has no buttons, but a draft made before it locked is still unsaved: the tab
    // keeps reporting it, so the tab dot and the shell guard see it, and the pane stays empty.
    if (readOnly) return dirty ? { buttons: [], feedback: null, dirty } : null;
    let saveLabel = needsConfirm ? t('pane.confirm') : t('pane.save');
    if (isPending) saveLabel = t('pane.saving');
    return {
      buttons: [
        {
          key: 'save',
          label: saveLabel,
          variant: 'default',
          onClick: () => void save(),
          disabled: !canSave,
          pending: isPending,
        },
        {
          key: 'revert',
          label: t('pane.revert'),
          variant: 'outline',
          onClick: revert,
          disabled: !dirty || isPending,
        },
        ...(addressRequired
          ? [
              {
                key: 'identity',
                label: t('pane.openIdentity'),
                variant: 'outline' as const,
                onClick: () => onSelectTab('dados'),
              },
            ]
          : []),
      ],
      feedback,
      dirty,
    };
  }, [
    addressRequired,
    canSave,
    dirty,
    feedback,
    isPending,
    needsConfirm,
    onSelectTab,
    readOnly,
    revert,
    save,
    t,
  ]);
  useRegisterTabAction(onActionChange, action);

  let intro = t('intro.default');
  if (summary.status === 'SUSPENDED' && plan.readOnly === null) intro = t('intro.paymentSuspended');
  else if (plan.scheduled !== null && plan.scheduled.length > 0) intro = t('intro.scheduled');

  return (
    <div className="space-y-4" data-testid="billing-plan-editor">
      <PlanNotices
        plan={plan}
        summary={summary}
        readOnly={readOnly}
        needsConfirm={needsConfirm}
        f={f}
      />
      <p className="text-sm text-gray-600">{intro}</p>
      <div className="space-y-3">
        {plan.features.map((feature) => {
          const tier = selection[feature.featureKey];
          return (
            <PlanFeatureRow
              key={feature.featureKey}
              feature={feature}
              tier={tier}
              locked={editor.locked}
              unmet={tier === undefined ? [] : (issues.missing[feature.featureKey] ?? [])}
              inUse={
                feature.featureKey === 'BOOKING' && outcome.inUse !== null
                  ? { message: feedback?.body ?? '', blockers: outcome.inUse.blockers }
                  : null
              }
              scheduled={scheduledChangeOf(plan, feature.featureKey)}
              f={f}
              onToggle={() => editor.toggle(feature)}
              onTierChange={editor.setTier}
            />
          );
        })}
      </div>
      <PlanChangePreview
        features={plan.features}
        issues={issues}
        dirty={dirty}
        quote={preview.quote}
        isLoading={preview.isLoading}
        error={preview.error}
        onRetry={() => void preview.refetch()}
        savedTotalMinor={editor.savedTotalMinor}
        trial={needsConfirm}
        f={f}
      />
    </div>
  );
}

// The "Plano" tab (UC-136): the features of the plan with a switch each, the chatbot's level, what
// each change does and the new monthly total. The editor is mounted once the first read answers; a
// failed refresh keeps it (and the selection) with a message. An exempt account is never billed, so
// the page's exempt notice is all it sees here.
export function BillingPlanTab({
  summary,
  enabled,
  onActionChange,
  onSelectTab,
}: BillingPlanTabProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.plan');
  const tPage = useTranslations('dashboard.billing.page');
  const query = useBillingPlan(enabled && !summary.exempt);
  const f = useBillingFormatters(summary.currency, summary.timezone);
  const data = query.data;

  if (summary.exempt) return <div data-testid="billing-tab-plano" />;

  let body: React.JSX.Element;
  if (query.isError && !data) {
    body = (
      <FeedbackMessage
        title={t('loadErrorTitle')}
        onRetry={() => void query.refetch()}
        retryLabel={tPage('retry')}
        testId="billing-plan-error"
      >
        {t('loadErrorBody')}
      </FeedbackMessage>
    );
  } else if (!data) {
    body = <PlanSkeleton />;
  } else if (data.provisioning) {
    body = <BillingProvisioning onRetry={() => void query.refetch()} />;
  } else {
    body = (
      <PlanEditor
        plan={data}
        summary={summary}
        f={f}
        onActionChange={onActionChange}
        onSelectTab={onSelectTab}
      />
    );
  }

  return (
    <div className="space-y-4" data-testid="billing-tab-plano">
      <SectionCard title={t('title')} size="compact">
        {query.isError && data !== undefined && (
          <FeedbackMessage
            title={t('refreshErrorTitle')}
            onRetry={() => void query.refetch()}
            retryLabel={tPage('retry')}
            testId="billing-plan-refresh-error"
          >
            {t('refreshErrorBody')}
          </FeedbackMessage>
        )}
        {body}
      </SectionCard>
    </div>
  );
}
