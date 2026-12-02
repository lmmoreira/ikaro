'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useNow } from '../hooks/useNow';
import { buildSummaryButtons } from '../model/billing-summary-actions';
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

// The Resumo (UC-117): what the account is, what is owed and what is held. Pure drawing over the
// summary: the state decisions live in `buildBillingView`, the buttons in `buildSummaryButtons`.
export function BillingSummaryTab({
  summary,
  onSelectTab,
  onActionChange,
  talkToUsHref,
}: BillingSummaryTabProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.actions');
  const view = useMemo(() => buildBillingView(summary), [summary]);
  const f = useBillingFormatters(summary.currency, summary.timezone);
  const now = useNow();

  const confirmPlan = t('confirmPlan');
  const viewPlan = t('viewPlan');
  const talkToUs = t('talkToUs');
  const cancel = t('cancel');
  const action = useMemo<BillingTabAction>(
    () => ({
      buttons: buildSummaryButtons(view, {
        labels: { confirmPlan, viewPlan, talkToUs, cancel },
        onSelectTab,
        talkToUsHref,
      }),
      hint: null,
      feedback: null,
      dirty: false,
    }),
    [view, confirmPlan, viewPlan, talkToUs, cancel, onSelectTab, talkToUsHref],
  );
  useRegisterTabAction(onActionChange, action);

  return (
    <div className="space-y-4" data-testid="billing-tab-resumo" data-state={view.state}>
      <BillingSummaryNotices summary={summary} view={view} f={f} now={now} />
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
