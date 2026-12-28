'use client';

import { useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Card, CardContent } from '@/shared/components/ui/card';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useTenant } from '@/providers/tenant-provider';
import { useDiscardTrial } from '../hooks/useDiscardTrial';
import { useFirstFreshSummary } from '../hooks/useFirstFreshSummary';
import {
  discardFailureOf,
  slugMatches,
  slugMismatchShown,
  typedSlugOf,
} from '../model/discard-outcome';
import { ConfirmLoadError, ConfirmSkeleton } from './ConfirmPageStates';
import { ConfirmPaneButtons } from './ConfirmPaneButtons';
import { DiscardClosing, type DiscardClosingState } from './DiscardClosing';
import { DiscardCopy } from './DiscardCopy';
import { DiscardRefusal } from './DiscardRefusal';
import { DiscardSlugField } from './DiscardSlugField';

const BILLING_PAGE = '/dashboard/billing';

interface DiscardTrialPageProps {
  // The tenant's name for the first line of "what is erased"; empty when the session carries none.
  readonly tenantName: string;
}

// The failure of the discard, as the pane message under the buttons. The text is the backend's resolved
// message, never a fixed string: a retryable server error may mean the discard stood. A refusal keeps
// the neutral heading ("Descarte não disponível") that covers ever-paid, exempt and operator-suspended.
function useDiscardFeedback(failure: unknown): FeedbackModel | null {
  const t = useTranslations('dashboard.billing.discard');
  const locale = useResolvedLocale();
  const title = t('failureTitle');
  const refusedTitle = t('notAllowed.feedbackTitle');
  return useMemo<FeedbackModel | null>(() => {
    if (failure === null) return null;
    return {
      variant: 'error',
      title: discardFailureOf(failure) === 'NOT_ALLOWED' ? refusedTitle : title,
      body: resolveErrorMessageFromApiError(failure, locale),
      testId: 'billing-discard-feedback',
    };
  }, [failure, title, refusedTitle, locale]);
}

interface DiscardContentProps {
  readonly summary: BillingSummaryReadyResponse;
  readonly tenantName: string;
  readonly onDiscarded: (closing: DiscardClosingState) => void;
}

function DiscardContent({
  summary,
  tenantName,
  onDiscarded,
}: Readonly<DiscardContentProps>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.discard');
  const { tenantSlug } = useTenant();
  const discard = useDiscardTrial();
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const feedback = useDiscardFeedback(failure);

  const onConfirm = useCallback(async () => {
    setFailure(null);
    try {
      const { purgeAt } = await discard.mutateAsync(typedSlugOf(typed));
      onDiscarded({ purgeAt, currency: summary.currency, timezone: summary.timezone });
    } catch (error) {
      setFailure(error);
    }
  }, [discard, typed, onDiscarded, summary.currency, summary.timezone]);

  // Nothing to discard: the account paid, is exempt or is suspended by Ikaro, whether the summary said
  // so on arrival or the backend refused the call. Trying again cannot help, so the form goes away.
  if (!summary.canDiscard || (failure !== null && discardFailureOf(failure) === 'NOT_ALLOWED')) {
    return <DiscardRefusal canCancel={summary.canCancel} feedback={feedback} />;
  }

  const pending = discard.isPending;
  const matches = slugMatches(typed, tenantSlug);
  const buttons = (confirmTestId: string, backTestId: string) => (
    <ConfirmPaneButtons
      confirmLabel={t('confirm')}
      pendingLabel={t('confirming')}
      backLabel={t('back')}
      backHref={BILLING_PAGE}
      pending={pending}
      confirmDisabled={!matches}
      onConfirm={onConfirm}
      confirmTestId={confirmTestId}
      backTestId={backTestId}
    />
  );
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <DiscardCopy tenantName={tenantName} tenantSlug={tenantSlug} />
          <DiscardSlugField
            tenantSlug={tenantSlug}
            value={typed}
            onChange={setTyped}
            disabled={pending}
            mismatch={slugMismatchShown(typed, tenantSlug)}
          />
        </CardContent>
      </Card>
      <ActionPane
        actions={buttons('discard-confirm', 'discard-back')}
        mobileActions={buttons('discard-confirm-mobile', 'discard-back-mobile')}
        feedback={feedback}
      />
    </div>
  );
}

function DiscardPageContent({
  tenantName,
  onDiscarded,
}: Readonly<
  DiscardTrialPageProps & Pick<DiscardContentProps, 'onDiscarded'>
>): React.JSX.Element | null {
  const { summary, isError, refetch } = useFirstFreshSummary();
  if (summary === undefined) {
    if (isError) {
      return (
        <ConfirmLoadError testId="billing-discard-load-error" onRetry={() => void refetch()} />
      );
    }
    return <ConfirmSkeleton testId="billing-discard-skeleton" />;
  }
  // The account is still being created: the Resumo says so, there is nothing to discard yet.
  if (summary.provisioning) return null;
  return <DiscardContent summary={summary} tenantName={tenantName} onDiscarded={onDiscarded} />;
}

// The discard confirmation of a never-paid tenant (UC-141): one card with what is erased and kept, the
// typed slug, and a pane with the destructive action and "Cancelar". The `200` ends on a static closing
// message built from the response: the summary observer goes away with the form (it is not mounted in
// the closing state), so nothing reads the billing summary again and the page never polls. A STAFF or
// CUSTOMER session never reaches it (the proxy redirects it), and this guard keeps it that way: it makes
// no request and draws nothing for them.
export function DiscardTrialPage({
  tenantName,
}: Readonly<DiscardTrialPageProps>): React.JSX.Element | null {
  const { role, tenantSlug } = useTenant();
  const [closing, setClosing] = useState<DiscardClosingState | null>(null);
  if (role !== 'MANAGER') return null;
  if (closing !== null) {
    return <DiscardClosing {...closing} tenantName={tenantName} tenantSlug={tenantSlug} />;
  }
  return <DiscardPageContent tenantName={tenantName} onDiscarded={setClosing} />;
}
