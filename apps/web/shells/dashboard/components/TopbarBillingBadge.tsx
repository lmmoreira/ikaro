'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/shared/components/ui/badge';
import type { DashboardBillingStatus } from './topbar-status-context';

type BadgeVariant = 'neutral' | 'info' | 'success' | 'warning' | 'destructive';

const VARIANT_BY_STATUS: Readonly<Record<DashboardBillingStatus, BadgeVariant>> = {
  TRIAL: 'info',
  ACTIVE: 'success',
  PAST_DUE: 'warning',
  SUSPENDED: 'destructive',
  CANCELING: 'neutral',
  EXEMPT: 'neutral',
};

interface TopbarBillingBadgeProps {
  readonly status: DashboardBillingStatus;
}

// The subscription status of the billing page (UC-117), drawn at the right of the topbar like the
// service and booking statuses. Its own file keeps `Topbar` under the function-size cap.
export function TopbarBillingBadge({ status }: TopbarBillingBadgeProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.status');

  return (
    <Badge
      variant={VARIANT_BY_STATUS[status]}
      data-testid="billing-status-badge"
      className="shrink-0 px-3.5 py-2 text-[0.875rem] font-semibold"
    >
      {t(status)}
    </Badge>
  );
}
