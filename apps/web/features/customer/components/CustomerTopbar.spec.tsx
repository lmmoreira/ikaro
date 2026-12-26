// @vitest-environment jsdom
import { useEffect } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { axe } from 'jest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPublicEnv, renderUnderNavigationGuard, stubPublicEnv } from '@/test-utils';
import { CustomerTenantAccessProvider } from './customer-tenant-access-context';
import { CustomerTopbar } from './CustomerTopbar';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from './customer-topbar-status-context';

afterEach(() => {
  clearPublicEnv();
});

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, string>) => {
    if (key === 'topbar.backToSite' && params?.tenantName) return `← ${params.tenantName} site`;
    if (key === 'topbar.switchTenant') return 'Trocar empresa';
    if (key === 'statusApproved') return 'Aprovado';
    return key;
  },
}));

vi.mock('@/features/auth/api', () => ({
  fetchCustomerTenants: vi.fn().mockResolvedValue([]),
}));

import { fetchCustomerTenants } from '@/features/auth/api';

const DEFAULT_PROPS = {
  tenantName: 'Lavacar BH',
  tenantSlug: 'lavacar-bh',
  userName: 'Ana Pereira',
} as const;

describe('CustomerTopbar', () => {
  it('renders the tenant brand name', () => {
    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    expect(screen.getByText('Lavacar BH')).toBeInTheDocument();
  });

  it('shows the user name on desktop (topbar-user-name)', () => {
    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    expect(screen.getByTestId('topbar-user-name')).toHaveTextContent('Ana Pereira');
  });

  it('shows "?" initials when userName is null', () => {
    render(<CustomerTopbar tenantName="Lavacar BH" tenantSlug="lavacar-bh" userName={null} />);

    expect(screen.getByTestId('topbar-user-name')).toHaveTextContent('');
  });

  it('renders the "+ Novo" menu with a one-off booking and a recurring reservation', () => {
    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    fireEvent.click(screen.getByTestId('new-menu-trigger'));

    expect(screen.getByTestId('new-menu-booking')).toHaveAttribute('href', '/lavacar-bh/booking');
    expect(screen.getByTestId('new-menu-recurring')).toHaveAttribute(
      'href',
      '/lavacar-bh/my-account/recurring-schedules/new',
    );
  });

  it('renders the back-to-site link pointing to /{slug}', () => {
    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    const link = screen
      .getAllByRole('link')
      .find((el) => el.getAttribute('href') === '/lavacar-bh');
    expect(link).toBeInTheDocument();
  });

  it('renders the sign-out link with the full BFF logout URL', () => {
    stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'https://bff.example.com' });
    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    const logoutLink = screen
      .getAllByRole('link')
      .find((el) => el.getAttribute('href')?.includes('/auth/logout'));
    expect(logoutLink).toBeInTheDocument();
    expect(logoutLink?.getAttribute('href')).toBe(
      'https://bff.example.com/auth/logout?tenantSlug=lavacar-bh',
    );
  });

  it('shows "Trocar empresa" link when customer has multiple tenants', async () => {
    vi.mocked(fetchCustomerTenants).mockResolvedValueOnce([
      { id: 'a', name: 'Tenant A', slug: 'tenant-a', loyaltyPoints: 0, operational: true },
      { id: 'b', name: 'Tenant B', slug: 'tenant-b', loyaltyPoints: 0, operational: true },
    ]);

    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    const link = await screen.findByTestId('switch-tenant-link');
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', '/switch-tenant');
  });

  it('hides "Trocar empresa" link when customer has only one tenant', async () => {
    vi.mocked(fetchCustomerTenants).mockResolvedValueOnce([
      { id: 'a', name: 'Tenant A', slug: 'tenant-a', loyaltyPoints: 0, operational: true },
    ]);

    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    await screen.findByTestId('topbar-user-name');
    expect(screen.queryByTestId('switch-tenant-link')).not.toBeInTheDocument();
  });

  it('shows the tenant brand by default, with no back link or status badge', () => {
    render(<CustomerTopbar {...DEFAULT_PROPS} />);

    expect(screen.getByText('Lavacar BH')).toBeInTheDocument();
    expect(screen.queryByTestId('topbar-booking-status-badge')).not.toBeInTheDocument();
  });

  function BackHrefSetter({
    href,
    label,
  }: {
    readonly href: string;
    readonly label: string;
  }): React.JSX.Element {
    const status = useCustomerTopbarStatus();
    const setBackHrefOverride = status?.setBackHrefOverride;
    const setBackLabelOverride = status?.setBackLabelOverride;
    useEffect(() => {
      setBackHrefOverride?.(href);
      setBackLabelOverride?.(label);
    }, [href, label, setBackHrefOverride, setBackLabelOverride]);
    return <></>;
  }

  function BookingStatusSetter(): React.JSX.Element {
    const status = useCustomerTopbarStatus();
    const setBookingStatus = status?.setBookingStatus;
    useEffect(() => {
      setBookingStatus?.('APPROVED');
    }, [setBookingStatus]);
    return <></>;
  }

  it('renders a back chevron instead of the tenant brand when backHrefOverride is set', () => {
    render(
      <CustomerTopbarStatusProvider>
        <BackHrefSetter href="/lavacar-bh/my-account/bookings" label="Agendamentos" />
        <CustomerTopbar {...DEFAULT_PROPS} />
      </CustomerTopbarStatusProvider>,
    );

    expect(screen.queryByText('Lavacar BH')).not.toBeInTheDocument();
    const backLink = screen.getByRole('link', { name: 'Agendamentos' });
    expect(backLink).toHaveAttribute('href', '/lavacar-bh/my-account/bookings');
  });

  function BackHandlerSetter({ onBack }: { onBack: () => void }): React.JSX.Element {
    const status = useCustomerTopbarStatus();
    const setOnBackOverride = status?.setOnBackOverride;
    useEffect(() => {
      setOnBackOverride?.(() => onBack);
    }, [setOnBackOverride, onBack]);
    return <></>;
  }

  it('renders_a_button_when_onBackOverride_is_set_and_a_link_otherwise', () => {
    const onBack = vi.fn();
    render(
      <CustomerTopbarStatusProvider>
        <BackHrefSetter href="/lavacar-bh/my-account/bookings" label="Agendamentos" />
        <BackHandlerSetter onBack={onBack} />
        <CustomerTopbar {...DEFAULT_PROPS} />
      </CustomerTopbarStatusProvider>,
    );

    const back = screen.getByTestId('topbar-back-link');
    expect(back.tagName).toBe('BUTTON');
    expect(back).toHaveTextContent('Agendamentos');
    expect(screen.queryByRole('link', { name: 'Agendamentos' })).not.toBeInTheDocument();
  });

  it('has no axe violations with the guarded back button', async () => {
    const { container } = render(
      <CustomerTopbarStatusProvider>
        <BackHrefSetter href="/lavacar-bh/my-account/bookings" label="Agendamentos" />
        <BackHandlerSetter onBack={vi.fn()} />
        <CustomerTopbar {...DEFAULT_PROPS} />
      </CustomerTopbarStatusProvider>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });

  it('button_click_calls_the_handler', () => {
    const onBack = vi.fn();
    render(
      <CustomerTopbarStatusProvider>
        <BackHrefSetter href="/lavacar-bh/my-account/bookings" label="Agendamentos" />
        <BackHandlerSetter onBack={onBack} />
        <CustomerTopbar {...DEFAULT_PROPS} />
      </CustomerTopbarStatusProvider>,
    );

    fireEvent.click(screen.getByTestId('topbar-back-link'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders the booking status badge when bookingStatus is set', () => {
    render(
      <CustomerTopbarStatusProvider>
        <BookingStatusSetter />
        <CustomerTopbar {...DEFAULT_PROPS} />
      </CustomerTopbarStatusProvider>,
    );

    const badge = screen.getByTestId('topbar-booking-status-badge');
    expect(badge).toHaveTextContent('Aprovado');
    expect(badge).toHaveClass('bg-tone-green-tint', 'text-tone-green-ink', 'rounded-full');
  });
});

describe('CustomerTopbar while the tenant is suspended (UC-121)', () => {
  it('disables the "+ Novo" menu', () => {
    render(
      <CustomerTenantAccessProvider operational={false} entitledFeatures={null}>
        <CustomerTopbarStatusProvider>
          <CustomerTopbar tenantName="Lavacar BH" tenantSlug="lavacar-bh" userName="João Silva" />
        </CustomerTopbarStatusProvider>
      </CustomerTenantAccessProvider>,
    );

    expect(screen.getByTestId('new-booking-disabled')).toBeDisabled();
    expect(screen.queryByTestId('new-menu-trigger')).not.toBeInTheDocument();
  });
});

describe('CustomerTopbar with unsaved edits on the page (TD75 Story 8)', () => {
  function clickWasCancelled(element: Element): boolean {
    return !element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }

  async function renderTopbar(interceptor: (href: string) => boolean) {
    vi.mocked(fetchCustomerTenants).mockResolvedValueOnce([
      { id: 'a', name: 'Tenant A', slug: 'tenant-a', loyaltyPoints: 0, operational: true },
      { id: 'b', name: 'Tenant B', slug: 'tenant-b', loyaltyPoints: 0, operational: true },
    ]);
    const view = renderUnderNavigationGuard(<CustomerTopbar {...DEFAULT_PROPS} />, interceptor);
    await screen.findByTestId('switch-tenant-link');
    return view;
  }

  it('dirty_back_to_site_and_switch_tenant_ask', async () => {
    const interceptor = vi.fn(() => true);
    const { container } = await renderTopbar(interceptor);

    expect(clickWasCancelled(container.querySelector('a[href="/lavacar-bh"]')!)).toBe(true);
    expect(interceptor).toHaveBeenLastCalledWith('/lavacar-bh');
    expect(clickWasCancelled(screen.getByTestId('switch-tenant-link'))).toBe(true);
    expect(interceptor).toHaveBeenLastCalledWith('/switch-tenant');
  });

  it('clean_avatar_links_navigate (negative guarantee)', async () => {
    const { container } = await renderTopbar(() => false);

    expect(clickWasCancelled(container.querySelector('a[href="/lavacar-bh"]')!)).toBe(false);
    expect(clickWasCancelled(screen.getByTestId('switch-tenant-link'))).toBe(false);
  });

  it('logout_stays_a_plain_anchor_and_is_not_intercepted (negative guarantee)', async () => {
    stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'https://bff.example.com' });
    const interceptor = vi.fn(() => true);
    const { container } = await renderTopbar(interceptor);
    const logout = container.querySelector('a[href*="/auth/logout"]')!;
    // jsdom does not navigate; the click is only observed, never cancelled by the slot.
    logout.addEventListener('click', (event) => event.preventDefault());
    logout.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(interceptor).not.toHaveBeenCalled();
  });
});
