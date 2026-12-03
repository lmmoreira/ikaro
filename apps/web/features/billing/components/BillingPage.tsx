'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { useTenant } from '@/providers/tenant-provider';
import { useDashboardTopbarStatus } from '@/shells/dashboard/components/topbar-status-context';
import { useBillingSummary } from '../hooks/useBillingSummary';
import { useBillingTopbarStatus } from '../hooks/useBillingTopbarStatus';
import { buildBillingView } from '../model/billing-view-model';
import { BillingProvisioning } from './BillingProvisioning';
import { BillingSkeleton } from './BillingSkeleton';
import { BillingTabs } from './BillingTabs';

interface BillingPageProps {
  // The owner tenant's booking page, or `null` while its slug is not configured (S33).
  readonly talkToUsHref: string | null;
}

function BillingLoadError({
  onRetry,
  talkToUsHref,
}: Readonly<{ onRetry: () => void; talkToUsHref: string | null }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  return (
    <div className="space-y-3" data-testid="billing-load-error">
      <FeedbackMessage
        title={t('page.loadErrorTitle')}
        onRetry={onRetry}
        retryLabel={t('page.retry')}
      >
        {t('page.loadErrorBody')}
      </FeedbackMessage>
      {talkToUsHref !== null && (
        <Button asChild variant="outline">
          <Link href={talkToUsHref}>{t('actions.talkToUs')}</Link>
        </Button>
      )}
    </div>
  );
}

// A failed refresh keeps the last reading on screen, which may be out of date: say so, with a retry.
// It applies to every cached answer, the provisioning one included.
function BillingRefreshError({ onRetry }: Readonly<{ onRetry: () => void }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  return (
    <FeedbackMessage
      title={t('refreshErrorTitle')}
      onRetry={onRetry}
      retryLabel={t('retry')}
      testId="billing-refresh-error"
    >
      {t('refreshErrorBody')}
    </FeedbackMessage>
  );
}

function BillingReadyPage({
  summary,
  talkToUsHref,
}: Readonly<{
  summary: BillingSummaryReadyResponse;
  talkToUsHref: string | null;
}>): React.JSX.Element {
  // The title is the topbar's and so is the status badge (like the service pages): the body starts
  // with the tab bar. The setter is passed in because a hook may not import the shell's context.
  const topbarStatus = useDashboardTopbarStatus();
  useBillingTopbarStatus(buildBillingView(summary).badge, topbarStatus?.setBillingStatus);
  return <BillingTabs summary={summary} talkToUsHref={talkToUsHref} />;
}

function BillingPageContent({ talkToUsHref }: BillingPageProps): React.JSX.Element {
  const query = useBillingSummary();
  const summary = query.data;
  const retry = () => void query.refetch();

  if (summary === undefined) {
    if (query.isError) return <BillingLoadError onRetry={retry} talkToUsHref={talkToUsHref} />;
    return <BillingSkeleton />;
  }

  return (
    <div className="space-y-4">
      {query.isError && <BillingRefreshError onRetry={retry} />}
      {summary.provisioning ? (
        <BillingProvisioning onRetry={retry} />
      ) : (
        <BillingReadyPage summary={summary} talkToUsHref={talkToUsHref} />
      )}
    </div>
  );
}

// The manager's "Assinatura" page (UC-117). A STAFF or CUSTOMER session never reaches it (the proxy
// redirects it), and this guard keeps it that way even if it were rendered: it makes no request and
// draws nothing, so no suspension reason or amount reaches a non-manager.
export function BillingPage(props: BillingPageProps): React.JSX.Element | null {
  const { role } = useTenant();
  if (role !== 'MANAGER') return null;
  return <BillingPageContent {...props} />;
}
