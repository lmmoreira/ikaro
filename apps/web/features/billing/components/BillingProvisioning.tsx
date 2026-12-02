'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/shared/components/ui/button';
import { Notice } from '@/shared/components/ui/notice';

// UC-117 A9: the account exists but its subscription is still being created (the provisioning
// window), so the summary answers `{ provisioning: true }`. It is a wait, never an error.
export function BillingProvisioning({
  onRetry,
}: Readonly<{ onRetry: () => void }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  return (
    <div className="space-y-3" data-testid="billing-provisioning">
      <Notice variant="info" title={t('provisioningTitle')}>
        {t('provisioningBody')}
      </Notice>
      <Button type="button" variant="outline" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}
