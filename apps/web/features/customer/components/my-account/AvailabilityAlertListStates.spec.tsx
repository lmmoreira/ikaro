// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TenantProvider } from '@/providers/tenant-provider';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import {
  AvailabilityAlertListError,
  AvailabilityAlertListSkeleton,
} from './AvailabilityAlertListStates';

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

function inAccount(node: React.JSX.Element): React.JSX.Element {
  return (
    <TenantProvider tenantId="t-1" tenantSlug="lavacar-bh">
      <CustomerTopbarStatusProvider>
        <BackProbe />
        {node}
      </CustomerTopbarStatusProvider>
    </TenantProvider>
  );
}

describe('AvailabilityAlertListSkeleton', () => {
  it('shows the back to Agendamentos of the tenant', () => {
    render(inAccount(<AvailabilityAlertListSkeleton />));

    expect(screen.getByTestId('back')).toHaveTextContent(
      '/lavacar-bh/my-account/bookings|nav.bookings',
    );
  });

  it('shows the title and the loading message', () => {
    render(<AvailabilityAlertListSkeleton />);

    expect(screen.getByTestId('alerts-loading')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('loading');
  });
});

describe('AvailabilityAlertListError', () => {
  it('shows the back to Agendamentos of the tenant', () => {
    render(inAccount(<AvailabilityAlertListError onRetry={vi.fn()} />));

    expect(screen.getByTestId('back')).toHaveTextContent(
      '/lavacar-bh/my-account/bookings|nav.bookings',
    );
  });

  it('announces the failure and retries on "Tentar novamente"', () => {
    const onRetry = vi.fn();
    render(<AvailabilityAlertListError onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent('loadErrorTitle');

    fireEvent.click(screen.getByRole('button', { name: 'retry' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
