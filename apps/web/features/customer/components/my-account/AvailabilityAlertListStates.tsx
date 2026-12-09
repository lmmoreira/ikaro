'use client';

import { PageHeader } from '@/shared/components/ui/page-header';
import { useTranslations } from 'next-intl';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { useTenant } from '@/providers/tenant-provider';
import { useCustomerBackToBookings } from '../use-customer-topbar-back';

/** `07c` — the route's loading UI while the alerts are read. */
export function AvailabilityAlertListSkeleton(): React.JSX.Element {
  const t = useTranslations('customer.alerts');
  useCustomerBackToBookings(useTenant().tenantSlug);

  return (
    <div className="w-full" data-testid="alerts-loading">
      <PageHeader title={t('title')} />
      <output className="mt-6 block text-sm text-gray-500">{t('loading')}</output>
    </div>
  );
}

interface AvailabilityAlertListErrorProps {
  readonly onRetry: () => void;
}

/** `07d` — the alerts read failed; the route's error boundary offers a retry. */
export function AvailabilityAlertListError({
  onRetry,
}: AvailabilityAlertListErrorProps): React.JSX.Element {
  const t = useTranslations('customer.alerts');
  useCustomerBackToBookings(useTenant().tenantSlug);

  return (
    <div className="w-full" data-testid="alerts-load-error">
      <PageHeader title={t('title')} />
      <div className="mt-6">
        <FeedbackMessage title={t('loadErrorTitle')} onRetry={onRetry} retryLabel={t('retry')}>
          {t('loadErrorBody')}
        </FeedbackMessage>
      </div>
    </div>
  );
}
