// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderUnderNavigationGuard } from '@/test-utils';
import { CustomerBottomNav } from './CustomerBottomNav';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('next/navigation', () => ({
  usePathname: vi.fn().mockReturnValue('/lavacar-bh/my-account'),
}));

import { usePathname } from 'next/navigation';

function clickWasCancelled(link: Element): boolean {
  return !link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

describe('CustomerBottomNav', () => {
  it('renders links for home, bookings, and loyalty', () => {
    render(<CustomerBottomNav tenantSlug="lavacar-bh" />);

    const nav = screen.getByRole('navigation', { name: 'customer-bottom-nav' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"]')).toBeInTheDocument();
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')).toBeInTheDocument();
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')).toBeInTheDocument();
  });

  it('marks home as active with exact match on root path', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    render(<CustomerBottomNav tenantSlug="lavacar-bh" />);

    const nav = screen.getByRole('navigation', { name: 'customer-bottom-nav' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"] span')?.className).toContain(
      'text-blue-600',
    );
  });

  it('marks bookings as active on the bookings tab route', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account/bookings');
    render(<CustomerBottomNav tenantSlug="lavacar-bh" />);

    const nav = screen.getByRole('navigation', { name: 'customer-bottom-nav' });
    expect(
      nav.querySelector('a[href="/lavacar-bh/my-account/bookings"] span')?.className,
    ).toContain('text-blue-600');
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"] span')?.className).toContain(
      'text-gray-900/40',
    );
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('renders nothing on a booking detail drill-down route (M13-S28)', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account/bookings/booking-id');
    const { container } = render(<CustomerBottomNav tenantSlug="lavacar-bh" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing on the cancel confirmation drill-down route (M13-S28)', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account/bookings/booking-id/cancel');
    const { container } = render(<CustomerBottomNav tenantSlug="lavacar-bh" />);

    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    '/lavacar-bh/my-account/recurring-schedules',
    '/lavacar-bh/my-account/recurring-schedules/new',
    '/lavacar-bh/my-account/recurring-schedules/abc-123',
    '/lavacar-bh/my-account/alerts',
    '/lavacar-bh/my-account/alerts/abc-123',
  ])('renders nothing on the drill-down route "%s" (negative guarantee)', (pathname) => {
    vi.mocked(usePathname).mockReturnValue(pathname);
    render(<CustomerBottomNav tenantSlug="lavacar-bh" />);

    expect(screen.queryByRole('navigation', { name: 'customer-bottom-nav' })).toBeNull();
  });

  it('uses the provided tenantSlug in all href values', () => {
    vi.mocked(usePathname).mockReturnValue('/outro-tenant/my-account');
    render(<CustomerBottomNav tenantSlug="outro-tenant" />);

    const nav = screen.getByRole('navigation', { name: 'customer-bottom-nav' });
    expect(nav.querySelector('a[href="/outro-tenant/my-account"]')).toBeInTheDocument();
  });

  it('hides the loyalty tab for a tenant without LOYALTY', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    render(<CustomerBottomNav tenantSlug="lavacar-bh" entitledFeatures={['BOOKING']} />);

    const nav = screen.getByRole('navigation', { name: 'customer-bottom-nav' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')).toBeInTheDocument();
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')).not.toBeInTheDocument();
  });

  it('shows every tab when the entitled features are unknown (negative guarantee)', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    render(<CustomerBottomNav tenantSlug="lavacar-bh" entitledFeatures={null} />);

    const nav = screen.getByRole('navigation', { name: 'customer-bottom-nav' });
    expect(nav.querySelectorAll('a')).toHaveLength(3);
  });

  it('dirty_tab_click_is_taken_over_by_the_page', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    const interceptor = vi.fn(() => true);
    const { container } = renderUnderNavigationGuard(
      <CustomerBottomNav tenantSlug="lavacar-bh" />,
      interceptor,
    );
    const link = container.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')!;

    expect(clickWasCancelled(link)).toBe(true);
    expect(interceptor).toHaveBeenCalledWith('/lavacar-bh/my-account/loyalty');
  });

  it('clean_tab_click_navigates (negative guarantee)', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    const { container } = renderUnderNavigationGuard(
      <CustomerBottomNav tenantSlug="lavacar-bh" />,
      () => false,
    );
    const link = container.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')!;

    expect(clickWasCancelled(link)).toBe(false);
  });
});
