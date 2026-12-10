import { useTranslations } from 'next-intl';
import type { BillingChargeStatus } from '@ikaro/types';
import { Badge } from '@/shared/components/ui/badge';

type BadgeVariant = 'neutral' | 'info' | 'success' | 'warning' | 'destructive';

const CHARGE_VARIANT: Readonly<Record<BillingChargeStatus, BadgeVariant>> = {
  PENDING: 'info',
  PAID: 'success',
  OVERDUE: 'warning',
  FAILED: 'destructive',
  CANCELED: 'neutral',
  REFUNDED: 'neutral',
  CHARGEBACK: 'destructive',
};

// The status of one charge in the history and in the open-charge card. The subscription's own status
// is the topbar badge (`BillingPage` renders it through `TopbarStatusBadge`), not drawn here.
export function ChargeStatusBadge({
  status,
}: Readonly<{ status: BillingChargeStatus }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges.statuses');
  return <Badge variant={CHARGE_VARIANT[status]}>{t(status)}</Badge>;
}
