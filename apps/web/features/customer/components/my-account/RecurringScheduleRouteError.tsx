'use client';

import { useTenant } from '@/providers/tenant-provider';
import { useCustomerBackToBookings } from '../use-customer-topbar-back';
import { MyAccountRouteError } from './MyAccountRouteError';

interface RecurringScheduleRouteErrorProps {
  readonly onRetry: () => void;
}

/** The recurring reservations route's error boundary: the account's error view plus the back. */
export function RecurringScheduleRouteError({
  onRetry,
}: RecurringScheduleRouteErrorProps): React.JSX.Element {
  useCustomerBackToBookings(useTenant().tenantSlug);

  return <MyAccountRouteError onRetry={onRetry} />;
}
