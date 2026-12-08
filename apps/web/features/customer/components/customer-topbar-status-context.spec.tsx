// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from './customer-topbar-status-context';

function Probe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();

  return (
    <div>
      <p>{status?.bookingStatus ?? 'none'}</p>
      <p>{status?.backHrefOverride ?? 'href-none'}</p>
      <p>{status?.backLabelOverride ?? 'label-none'}</p>
      <button type="button" onClick={() => status?.setBookingStatus('APPROVED')}>
        booking
      </button>
      <button
        type="button"
        onClick={() => status?.setBackHrefOverride('/lavacar-bh/my-account/bookings')}
      >
        href
      </button>
      <button type="button" onClick={() => status?.setBackLabelOverride('Agendamentos')}>
        label
      </button>
    </div>
  );
}

describe('CustomerTopbarStatusProvider', () => {
  it('starts with no override state', () => {
    render(
      <CustomerTopbarStatusProvider>
        <Probe />
      </CustomerTopbarStatusProvider>,
    );

    expect(screen.getByText('none')).toBeInTheDocument();
    expect(screen.getByText('href-none')).toBeInTheDocument();
    expect(screen.getByText('label-none')).toBeInTheDocument();
  });

  it('lets consumers update the booking status', async () => {
    render(
      <CustomerTopbarStatusProvider>
        <Probe />
      </CustomerTopbarStatusProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'booking' }));

    expect(screen.getByText('APPROVED')).toBeInTheDocument();
  });

  it('lets consumers update the back href and label overrides', async () => {
    render(
      <CustomerTopbarStatusProvider>
        <Probe />
      </CustomerTopbarStatusProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'href' }));
    await userEvent.click(screen.getByRole('button', { name: 'label' }));

    expect(screen.getByText('/lavacar-bh/my-account/bookings')).toBeInTheDocument();
    expect(screen.getByText('Agendamentos')).toBeInTheDocument();
  });

  it('lets consumers register and clear the back handler', async () => {
    const onBack = vi.fn();
    function BackProbe(): React.JSX.Element {
      const status = useCustomerTopbarStatus();
      return (
        <div>
          <p>{status?.onBackOverride === null ? 'no-handler' : 'handler'}</p>
          <button type="button" onClick={() => status?.setOnBackOverride(() => onBack)}>
            register
          </button>
          <button type="button" onClick={() => status?.setOnBackOverride(null)}>
            clear
          </button>
          <button type="button" onClick={() => status?.onBackOverride?.()}>
            call
          </button>
        </div>
      );
    }
    render(
      <CustomerTopbarStatusProvider>
        <BackProbe />
      </CustomerTopbarStatusProvider>,
    );
    expect(screen.getByText('no-handler')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'register' }));
    await userEvent.click(screen.getByRole('button', { name: 'call' }));
    expect(screen.getByText('handler')).toBeInTheDocument();
    expect(onBack).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'clear' }));
    expect(screen.getByText('no-handler')).toBeInTheDocument();
  });

  it('returns null outside the provider', () => {
    function OutsideProbe(): React.JSX.Element {
      const status = useCustomerTopbarStatus();
      return <p>{status === null ? 'null' : 'not-null'}</p>;
    }
    render(<OutsideProbe />);

    expect(screen.getByText('null')).toBeInTheDocument();
  });

  it('the_provider_supplies_the_navigation_slot', () => {
    function SlotProbe(): React.JSX.Element {
      return <p>{useNavigationGuardRegistry() === null ? 'no-slot' : 'slot'}</p>;
    }
    render(
      <CustomerTopbarStatusProvider>
        <SlotProbe />
      </CustomerTopbarStatusProvider>,
    );
    expect(screen.getByText('slot')).toBeInTheDocument();
  });
});
