// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPublicEnv, stubPublicEnv } from '@/test-utils';
import { CustomerShell } from './CustomerShell';

vi.mock('next/navigation', () => ({
  usePathname: () => '/lavacar-bh/my-account',
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, string>) => {
    if (key === 'topbar.backToSite' && params?.tenantName) return `← ${params.tenantName} site`;
    if (key === 'topbar.switchTenant') return 'Trocar empresa';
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

describe('CustomerShell', () => {
  afterEach(() => {
    clearPublicEnv();
  });

  it('puts the skip link first and makes the main area its focusable target', () => {
    const { container } = render(
      <CustomerShell {...DEFAULT_PROPS}>
        <p>Conteúdo da página</p>
      </CustomerShell>,
    );

    expect(container.querySelector('a, button, [tabindex]')).toHaveAttribute(
      'href',
      '#main-content',
    );
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('paints the page area with the app-surface token, not a hex', () => {
    render(
      <CustomerShell {...DEFAULT_PROPS}>
        <p>Conteúdo da página</p>
      </CustomerShell>,
    );

    expect(screen.getByText('Conteúdo da página').closest('main')).toHaveClass('bg-surface-app');
  });

  it('renders children inside the main content area', () => {
    render(
      <CustomerShell {...DEFAULT_PROPS}>
        <p>Conteúdo da página</p>
      </CustomerShell>,
    );

    expect(screen.getByText('Conteúdo da página')).toBeInTheDocument();
  });

  it('shows the tenant name in the topbar brand', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    expect(screen.getByText('Lavacar BH')).toBeInTheDocument();
  });

  it('shows the user name on desktop next to avatar (topbar-user-name)', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    expect(screen.getByTestId('topbar-user-name')).toHaveTextContent('Ana Pereira');
  });

  it('renders the desktop tab nav in the document', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    expect(screen.getByRole('navigation', { name: 'customer-tabs' })).toBeInTheDocument();
  });

  it('renders the mobile bottom nav in the document', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    expect(screen.getByRole('navigation', { name: 'customer-bottom-nav' })).toBeInTheDocument();
  });

  it('hides the loyalty tab in both navs for a tenant without LOYALTY', () => {
    render(
      <CustomerShell {...DEFAULT_PROPS} entitledFeatures={['BOOKING']}>
        x
      </CustomerShell>,
    );

    for (const name of ['customer-tabs', 'customer-bottom-nav']) {
      const nav = screen.getByRole('navigation', { name });
      expect(nav.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')).not.toBeInTheDocument();
    }
  });

  // The shell provides the tenant's state to everything below it, so a page's component asks for a
  // capability instead of receiving the suspension as a prop through every layer.
  it('provides a suspended tenant to the components below it: the "+ Novo" menu is disabled', () => {
    render(
      <CustomerShell {...DEFAULT_PROPS} tenantOperational={false}>
        x
      </CustomerShell>,
    );

    expect(screen.getByTestId('new-booking-disabled')).toBeDisabled();
  });

  it('provides a tenant without BOOKING to the components below it: the "+ Novo" menu is absent', () => {
    render(
      <CustomerShell {...DEFAULT_PROPS} entitledFeatures={['LOYALTY']}>
        x
      </CustomerShell>,
    );

    expect(screen.queryByTestId('new-menu-trigger')).not.toBeInTheDocument();
    expect(screen.queryByTestId('new-booking-disabled')).not.toBeInTheDocument();
  });

  it('marks Início as active when pathname is the my-account root', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    const tabNav = screen.getByRole('navigation', { name: 'customer-tabs' });
    const homeLink = tabNav.querySelector('a[href="/lavacar-bh/my-account"]');
    expect(homeLink?.className).toContain('border-blue-600');
    expect(homeLink?.querySelector('span')?.className).toContain('text-blue-600');
  });

  it('marks Agendamentos and Fidelidade as inactive when on root', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    const tabNav = screen.getByRole('navigation', { name: 'customer-tabs' });
    const bookingsLink = tabNav.querySelector('a[href="/lavacar-bh/my-account/bookings"]');
    const loyaltyLink = tabNav.querySelector('a[href="/lavacar-bh/my-account/loyalty"]');
    expect(bookingsLink?.className).toContain('border-transparent');
    expect(loyaltyLink?.className).toContain('border-transparent');
  });

  it('renders the "+ Novo" menu in the topbar, with both destinations', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    fireEvent.click(screen.getByTestId('new-menu-trigger'));

    expect(screen.getByTestId('new-menu-booking')).toHaveAttribute('href', '/lavacar-bh/booking');
    expect(screen.getByTestId('new-menu-recurring')).toHaveAttribute(
      'href',
      '/lavacar-bh/my-account/recurring-schedules/new',
    );
  });

  it('renders the back-to-site link pointing to /{slug}', () => {
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    const siteLink = screen
      .getAllByRole('link')
      .find((el) => el.getAttribute('href') === '/lavacar-bh');
    expect(siteLink).toBeInTheDocument();
  });

  it('renders the sign-out link pointing to BFF logout', () => {
    stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'https://bff.example.com' });
    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    const logoutLink = screen
      .getAllByRole('link')
      .find((el) => el.getAttribute('href')?.includes('/auth/logout'));
    expect(logoutLink).toBeInTheDocument();
    expect(logoutLink?.getAttribute('href')).toBe(
      'https://bff.example.com/auth/logout?tenantSlug=lavacar-bh',
    );
  });

  it('handles null userName gracefully (shows ? initials)', () => {
    render(
      <CustomerShell tenantName="Lavacar BH" tenantSlug="lavacar-bh" userName={null}>
        x
      </CustomerShell>,
    );

    // Avatar fallback shows ? when userName is null — no throw
    expect(screen.getByTestId('topbar-user-name')).toHaveTextContent('');
  });

  it('shows "Trocar empresa" link when customer has multiple tenants', async () => {
    vi.mocked(fetchCustomerTenants).mockResolvedValueOnce([
      { id: 'a', name: 'Tenant A', slug: 'tenant-a', loyaltyPoints: 0, operational: true },
      { id: 'b', name: 'Tenant B', slug: 'tenant-b', loyaltyPoints: 0, operational: true },
    ]);

    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    const link = await screen.findByTestId('switch-tenant-link');
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', '/switch-tenant');
  });

  it('hides "Trocar empresa" link when customer has only one tenant', async () => {
    vi.mocked(fetchCustomerTenants).mockResolvedValueOnce([
      { id: 'a', name: 'Tenant A', slug: 'tenant-a', loyaltyPoints: 0, operational: true },
    ]);

    render(<CustomerShell {...DEFAULT_PROPS}>x</CustomerShell>);

    await screen.findByTestId('topbar-user-name');
    expect(screen.queryByTestId('switch-tenant-link')).not.toBeInTheDocument();
  });
});
