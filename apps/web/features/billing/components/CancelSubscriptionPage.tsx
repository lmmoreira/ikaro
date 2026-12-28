'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Card, CardContent } from '@/shared/components/ui/card';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useTenant } from '@/providers/tenant-provider';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useCancelSubscription } from '../hooks/useCancelSubscription';
import { useFirstFreshSummary } from '../hooks/useFirstFreshSummary';
import { cancelFailureOf } from '../model/billing-subscription-outcome';
import { cancelWordingOf, type CancelWording } from '../model/cancel-wording';
import { ConfirmBlock, renderConfirmStrong } from './ConfirmBlock';
import { ConfirmPaneButtons } from './ConfirmPaneButtons';
import { ConfirmLoadError, ConfirmSkeleton } from './ConfirmPageStates';

const BILLING_PAGE = '/dashboard/billing';

interface CancelSubscriptionPageProps {
  // The tenant's name for the question; empty when the session carries none.
  readonly tenantName: string;
}

// The wording variant → the key of its copy under `dashboard.billing.cancel.when|refund`.
const WORDING_KEY: Readonly<Record<CancelWording, string>> = {
  SCHEDULED: 'scheduled',
  SCHEDULED_TRIAL: 'scheduledTrial',
  IMMEDIATE_TRIAL: 'immediateTrial',
  IMMEDIATE_NEUTRAL: 'immediateNeutral',
};

// Which copy a summary gets. A paid trial prints its end date too; without one (it always has one)
// the plain scheduled copy is the honest fallback.
function wordingOfSummary(summary: BillingSummaryReadyResponse): CancelWording {
  const wording = cancelWordingOf(summary);
  return wording === 'SCHEDULED_TRIAL' && summary.trialEndsAt === null ? 'SCHEDULED' : wording;
}

function CancelCopy({
  summary,
  tenantName,
}: Readonly<{ summary: BillingSummaryReadyResponse; tenantName: string }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.cancel');
  const f = useBillingFormatters(summary.currency, summary.timezone);
  const key = WORDING_KEY[wordingOfSummary(summary)];
  const values = {
    strong: renderConfirmStrong,
    date: summary.cancelEffectiveAt === null ? '' : f.instant(summary.cancelEffectiveAt),
    trialEnd: summary.trialEndsAt === null ? '' : f.instant(summary.trialEndsAt),
  };
  return (
    <>
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-gray-900">
          {tenantName === '' ? t('headingAnonymous') : t('heading', { name: tenantName })}
        </h2>
        <p className="text-sm text-gray-500">{t('subtitle')}</p>
      </div>
      <ConfirmBlock title={t('whenTitle')}>
        <p data-testid="cancel-when">{t.rich(`when.${key}`, values)}</p>
      </ConfirmBlock>
      <ConfirmBlock title={t('refundTitle')}>
        <p data-testid="cancel-refund">{t.rich(`refund.${key}`, values)}</p>
      </ConfirmBlock>
      <ConfirmBlock title={t('dataTitle')}>
        <ul className="list-disc space-y-1 pl-5" data-testid="cancel-data">
          <li>{t.rich('data.retention', values)}</li>
          <li>{t.rich('data.reactivate', values)}</li>
        </ul>
      </ConfirmBlock>
    </>
  );
}

// Desktop and mobile each render the controls, so the two copies carry different, static test ids.
interface CancelButtonsProps {
  readonly pending: boolean;
  readonly onConfirm: () => void;
  readonly confirmTestId: string;
  readonly backTestId: string;
}

function CancelButtons({
  pending,
  onConfirm,
  confirmTestId,
  backTestId,
}: Readonly<CancelButtonsProps>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.cancel');
  return (
    <ConfirmPaneButtons
      confirmLabel={t('confirm')}
      pendingLabel={t('confirming')}
      backLabel={t('back')}
      backHref={BILLING_PAGE}
      pending={pending}
      onConfirm={onConfirm}
      confirmTestId={confirmTestId}
      backTestId={backTestId}
    />
  );
}

// The failure of the cancel, as the pane message under the buttons. The primary keeps its label, so the
// manager retries with the same button. The text is the backend's resolved message, never a fixed
// string: a retryable server error may mean the cancel stood.
function useCancelFeedback(failure: unknown): FeedbackModel | null {
  const t = useTranslations('dashboard.billing.cancel');
  const locale = useResolvedLocale();
  const title = t('failureTitle');
  return useMemo<FeedbackModel | null>(
    () =>
      failure === null
        ? null
        : {
            variant: 'error',
            title,
            body: resolveErrorMessageFromApiError(failure, locale),
            testId: 'billing-cancel-feedback',
          },
    [failure, title, locale],
  );
}

function CancelContent({
  summary,
  tenantName,
}: Readonly<{ summary: BillingSummaryReadyResponse; tenantName: string }>): React.JSX.Element {
  const router = useRouter();
  const cancel = useCancelSubscription();
  const [failure, setFailure] = useState<unknown>(null);
  const feedback = useCancelFeedback(failure);

  const onConfirm = useCallback(async () => {
    setFailure(null);
    try {
      await cancel.mutateAsync();
      router.push(BILLING_PAGE);
    } catch (error) {
      // The state moved under the page (already scheduled, nothing left to cancel): the Resumo shows it.
      if (cancelFailureOf(error) === 'STATE_CHANGED') router.push(BILLING_PAGE);
      else setFailure(error);
    }
  }, [cancel, router]);

  const pending = cancel.isPending;
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <CancelCopy summary={summary} tenantName={tenantName} />
        </CardContent>
      </Card>
      <ActionPane
        actions={
          <CancelButtons
            pending={pending}
            onConfirm={onConfirm}
            confirmTestId="cancel-confirm"
            backTestId="cancel-back"
          />
        }
        mobileActions={
          <CancelButtons
            pending={pending}
            onConfirm={onConfirm}
            confirmTestId="cancel-confirm-mobile"
            backTestId="cancel-back-mobile"
          />
        }
        feedback={feedback}
      />
    </div>
  );
}

function CancelPageContent({ tenantName }: CancelSubscriptionPageProps): React.JSX.Element | null {
  const router = useRouter();
  const { summary, isError, refetch } = useFirstFreshSummary();
  const nothingToCancel = summary !== undefined && (summary.provisioning || !summary.canCancel);

  // A visit with nothing to cancel (suspended, exempt, already scheduled, the account still being
  // created) has no page of its own: the Resumo shows the real state. Decided on the first reading only.
  useEffect(() => {
    if (nothingToCancel) router.replace(BILLING_PAGE);
  }, [nothingToCancel, router]);

  if (summary === undefined) {
    if (isError)
      return <ConfirmLoadError testId="billing-cancel-load-error" onRetry={() => void refetch()} />;
    return <ConfirmSkeleton testId="billing-cancel-skeleton" />;
  }
  if (summary.provisioning || !summary.canCancel) return null;
  return <CancelContent summary={summary} tenantName={tenantName} />;
}

// The cancel confirmation (UC-133): one card with what changes, and a pane with the destructive action
// and "Voltar". The wording is chosen from the summary read before the click; the outcome is the
// Resumo's (the page returns there). A STAFF or CUSTOMER session never reaches it (the proxy redirects
// it), and this guard keeps it that way: it makes no request and draws nothing for them.
export function CancelSubscriptionPage(
  props: CancelSubscriptionPageProps,
): React.JSX.Element | null {
  const { role } = useTenant();
  if (role !== 'MANAGER') return null;
  return <CancelPageContent {...props} />;
}
