// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TenantProvider } from '@/providers/tenant-provider';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { RecurringScheduleRouteError } from './RecurringScheduleRouteError';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

function BackProbe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <p data-testid="back">
      {status?.backHrefOverride ?? 'none'}|{status?.backLabelOverride ?? 'none'}
    </p>
  );
}

function renderError(onRetry: () => void) {
  return render(
    <TenantProvider tenantId="t-1" tenantSlug="lavacar-bh">
      <CustomerTopbarStatusProvider>
        <BackProbe />
        <RecurringScheduleRouteError onRetry={onRetry} />
      </CustomerTopbarStatusProvider>
    </TenantProvider>,
  );
}

describe('RecurringScheduleRouteError', () => {
  it('shows the back to Agendamentos of the tenant', () => {
    renderError(vi.fn());

    expect(screen.getByTestId('back')).toHaveTextContent(
      '/lavacar-bh/my-account/bookings|nav.bookings',
    );
  });

  it('renders the account error view and retries through the boundary reset', () => {
    const onRetry = vi.fn();
    renderError(onRetry);

    expect(screen.getByTestId('my-account-route-error')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'retry' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
