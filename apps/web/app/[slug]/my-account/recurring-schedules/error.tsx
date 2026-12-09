'use client';

import { RecurringScheduleRouteError } from '@/features/customer/components/my-account/RecurringScheduleRouteError';

interface RecurringSchedulesRouteErrorProps {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}

export default function RecurringSchedulesRouteError({
  error: _error,
  reset,
}: RecurringSchedulesRouteErrorProps): React.JSX.Element {
  return <RecurringScheduleRouteError onRetry={reset} />;
}
