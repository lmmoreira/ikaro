import { useTranslations } from 'next-intl';
import type { BillingChargeStatus } from '@ikaro/types';
import { Badge } from '@/shared/components/ui/badge';
import type { BillingBadgeKey } from '../model/billing-view-model';

type BadgeVariant = 'neutral' | 'info' | 'success' | 'warning' | 'destructive';

const SUBSCRIPTION_VARIANT: Readonly<Record<BillingBadgeKey, BadgeVariant>> = {
  TRIAL: 'info',
  ACTIVE: 'success',
  PAST_DUE: 'warning',
  SUSPENDED: 'destructive',
  CANCELING: 'neutral',
  EXEMPT: 'neutral',
};

const CHARGE_VARIANT: Readonly<Record<BillingChargeStatus, BadgeVariant>> = {
  PENDING: 'info',
  PAID: 'success',
  OVERDUE: 'warning',
  FAILED: 'destructive',
  CANCELED: 'neutral',
  REFUNDED: 'neutral',
  CHARGEBACK: 'destructive',
};

export function BillingStatusBadge({
  badge,
}: Readonly<{ badge: BillingBadgeKey }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.status');
  return (
    <Badge variant={SUBSCRIPTION_VARIANT[badge]} data-testid="billing-status-badge">
      {t(badge)}
    </Badge>
  );
}

// The status of one charge in the history and in the open-charge card.
export function ChargeStatusBadge({
  status,
}: Readonly<{ status: BillingChargeStatus }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.charges.statuses');
  return <Badge variant={CHARGE_VARIANT[status]}>{t(status)}</Badge>;
}
