'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FeedbackMessage, type FeedbackModel } from '@/shared/components/ui/feedback-message';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useTenant } from '@/providers/tenant-provider';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useBillingSummary } from '../hooks/useBillingSummary';
import { useCancelSubscription } from '../hooks/useCancelSubscription';
import { cancelFailureOf } from '../model/billing-subscription-outcome';
import { cancelWordingOf, type CancelWording } from '../model/cancel-wording';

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

function renderStrong(chunks: React.ReactNode): React.JSX.Element {
  return <strong className="font-semibold text-gray-900">{chunks}</strong>;
}

// The first summary the page saw, kept for good. The wording is chosen BEFORE the click so the page
// states what will happen; the refetch that follows the cancel must not rewrite it under the manager's
// eyes (the page is gone by then, but a retry after a failure meets the same text).
function useFirstValue<T>(value: T | undefined): T | undefined {
  const [first, setFirst] = useState(value);
  if (first === undefined && value !== undefined) setFirst(value);
  return first;
}

function Block({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <section className="space-y-1.5 border-t border-gray-100 pt-4">
      <h3 className="text-[0.8125rem] font-semibold text-gray-900">{title}</h3>
      <div className="text-sm leading-6 text-gray-700">{children}</div>
    </section>
  );
}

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
    strong: renderStrong,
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
      <Block title={t('whenTitle')}>
        <p data-testid="cancel-when">{t.rich(`when.${key}`, values)}</p>
      </Block>
      <Block title={t('refundTitle')}>
        <p data-testid="cancel-refund">{t.rich(`refund.${key}`, values)}</p>
      </Block>
      <Block title={t('dataTitle')}>
        <ul className="list-disc space-y-1 pl-5" data-testid="cancel-data">
          <li>{t.rich('data.retention', values)}</li>
          <li>{t.rich('data.reactivate', values)}</li>
        </ul>
      </Block>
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
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="destructive"
        className="w-full"
        disabled={pending}
        onClick={onConfirm}
        data-testid={confirmTestId}
      >
        {pending ? t('confirming') : t('confirm')}
      </Button>
      {/* A link cannot be disabled: while the request runs "Voltar" is a disabled button, so the manager
          cannot leave before the answer and miss a failure or the outcome. */}
      {pending ? (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled
          data-testid={backTestId}
        >
          {t('back')}
        </Button>
      ) : (
        <Button asChild variant="outline" className="w-full">
          <Link href={BILLING_PAGE} data-testid={backTestId}>
            {t('back')}
          </Link>
        </Button>
      )}
    </div>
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
    <div className="grid gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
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

// `ui/` has no skeleton primitive: inline `animate-pulse` blocks, like the billing page's own.
function CancelSkeleton(): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  return (
    <div
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      aria-busy="true"
      data-testid="billing-cancel-skeleton"
    >
      <p className="sr-only">{t('loading')}</p>
      <div className="h-72 animate-pulse rounded-lg bg-gray-100" />
      <div className="hidden h-32 animate-pulse rounded-lg bg-gray-100 lg:block" />
    </div>
  );
}

function CancelLoadError({ onRetry }: Readonly<{ onRetry: () => void }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  return (
    <Card>
      <CardContent className="p-5 lg:p-6">
        <FeedbackMessage
          title={t('loadErrorTitle')}
          onRetry={onRetry}
          retryLabel={t('retry')}
          testId="billing-cancel-load-error"
        >
          {t('loadErrorBody')}
        </FeedbackMessage>
      </CardContent>
    </Card>
  );
}

function CancelPageContent({ tenantName }: CancelSubscriptionPageProps): React.JSX.Element | null {
  const router = useRouter();
  const query = useBillingSummary();
  // The wording must come from a reading taken after this page opened and that SUCCEEDED, never from a
  // cache that an earlier visit left behind: a failed refetch keeps the old data and sets `isError`, and
  // an old reading can state terms that are no longer true (a payment landed since). So the page waits
  // for the refetch, and when it fails it shows the load error with a retry instead of a confirmation.
  const reading = query.isFetchedAfterMount && !query.isError ? query.data : undefined;
  const summary = useFirstValue(reading);
  const nothingToCancel = summary !== undefined && (summary.provisioning || !summary.canCancel);

  // A visit with nothing to cancel (suspended, exempt, already scheduled, the account still being
  // created) has no page of its own: the Resumo shows the real state. Decided on the first reading only.
  useEffect(() => {
    if (nothingToCancel) router.replace(BILLING_PAGE);
  }, [nothingToCancel, router]);

  if (summary === undefined) {
    if (query.isError) return <CancelLoadError onRetry={() => void query.refetch()} />;
    return <CancelSkeleton />;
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
