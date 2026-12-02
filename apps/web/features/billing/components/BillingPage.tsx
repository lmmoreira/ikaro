'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BillingSummaryResponse } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { useTenant } from '@/providers/tenant-provider';
import { useBillingSummary } from '../hooks/useBillingSummary';
import { buildBillingView } from '../model/billing-view-model';
import { BillingProvisioning } from './BillingProvisioning';
import { BillingSkeleton } from './BillingSkeleton';
import { BillingStatusBadge } from './BillingStatusBadge';
import { BillingTabs } from './BillingTabs';

interface BillingPageProps {
  // The server read of the page; absent when it failed, and the page then reads and shows its retry.
  readonly initialSummary?: BillingSummaryResponse;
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

function BillingPageContent({ initialSummary, talkToUsHref }: BillingPageProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  const query = useBillingSummary(initialSummary);
  const summary = query.data;

  if (summary === undefined) {
    if (query.isError) {
      return <BillingLoadError onRetry={() => void query.refetch()} talkToUsHref={talkToUsHref} />;
    }
    return <BillingSkeleton />;
  }
  if (summary.provisioning) return <BillingProvisioning onRetry={() => void query.refetch()} />;
  // A failed refresh keeps the last reading on screen (it may be out of date): say so, with a retry.
  const refreshFailed = query.isError;

  return (
    <div className="space-y-4">
      {refreshFailed && (
        <FeedbackMessage
          title={t('refreshErrorTitle')}
          onRetry={() => void query.refetch()}
          retryLabel={t('retry')}
          testId="billing-refresh-error"
        >
          {t('refreshErrorBody')}
        </FeedbackMessage>
      )}
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold text-gray-900">{t('heading')}</h1>
        <BillingStatusBadge badge={buildBillingView(summary).badge} />
      </div>
      <BillingTabs summary={summary} talkToUsHref={talkToUsHref} />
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
