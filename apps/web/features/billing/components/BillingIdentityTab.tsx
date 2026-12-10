'use client';

import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { SectionCard } from '@/shared/components/ui/section-card';
import type { AddressLookup } from '@/shared/lib/address/address-lookup.port';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { useBillingIdentity } from '../hooks/useBillingIdentity';
import type { BillingTabActionChange } from '../model/billing-tab-action';
import { AddressRequiredNotice } from './AddressRequiredNotice';
import { BillingIdentityForm } from './BillingIdentityForm';
import { BillingProvisioning } from './BillingProvisioning';

interface BillingIdentityTabProps {
  readonly summary: BillingSummaryReadyResponse;
  // False until the tab is first opened: each tab fetches lazily.
  readonly enabled: boolean;
  readonly onActionChange: BillingTabActionChange;
  readonly addressLookup?: AddressLookup;
}

function IdentitySkeleton(): React.JSX.Element {
  return (
    <div className="space-y-3" aria-busy="true" data-testid="billing-identity-loading">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="h-10 animate-pulse rounded-md bg-gray-100" />
      ))}
    </div>
  );
}

// The "Dados de cobrança" tab (UC-118): the tax id, legal name, billing e-mail and address that go on
// the invoices. The form is mounted once the first read answers; a failed refresh keeps it (and what
// was typed) with a message. No web gate for a suspended manager: they may edit, the backend allows it.
// An exempt account is never billed, so the page's exempt notice is all it sees here.
export function BillingIdentityTab({
  summary,
  enabled,
  onActionChange,
  addressLookup,
}: BillingIdentityTabProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.identity');
  const tPage = useTranslations('dashboard.billing.page');
  const query = useBillingIdentity(enabled && !summary.exempt);
  const f = useBillingFormatters(summary.currency, summary.timezone);
  const data = query.data;

  if (summary.exempt) return <div data-testid="billing-tab-details" />;

  let body: React.JSX.Element;
  if (query.isError && !data) {
    body = (
      <FeedbackMessage
        title={t('loadErrorTitle')}
        onRetry={() => void query.refetch()}
        retryLabel={tPage('retry')}
        testId="billing-identity-error"
      >
        {t('loadErrorBody')}
      </FeedbackMessage>
    );
  } else if (!data) {
    body = <IdentitySkeleton />;
  } else if (data.provisioning) {
    body = <BillingProvisioning onRetry={() => void query.refetch()} />;
  } else {
    body = (
      <BillingIdentityForm
        identity={data}
        countryCode={summary.countryCode}
        onActionChange={onActionChange}
        addressLookup={addressLookup}
      />
    );
  }

  return (
    <div className="space-y-4" data-testid="billing-tab-details">
      {summary.addressRequired && <AddressRequiredNotice summary={summary} f={f} />}
      <SectionCard title={t('title')} size="compact">
        {query.isError && data !== undefined && (
          <FeedbackMessage
            title={t('refreshErrorTitle')}
            onRetry={() => void query.refetch()}
            retryLabel={tPage('retry')}
            testId="billing-identity-refresh-error"
          >
            {t('refreshErrorBody')}
          </FeedbackMessage>
        )}
        {body}
      </SectionCard>
    </div>
  );
}
