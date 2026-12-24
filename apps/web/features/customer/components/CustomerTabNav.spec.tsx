// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderUnderNavigationGuard } from '@/test-utils';
import { CustomerTabNav } from './CustomerTabNav';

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

describe('CustomerTabNav', () => {
  it('renders links for home, bookings, and loyalty', () => {
    render(<CustomerTabNav tenantSlug="lavacar-bh" />);

    const nav = screen.getByRole('navigation', { name: 'customer-tabs' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"]')).toBeInTheDocument();
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')).toBeInTheDocument();
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')).toBeInTheDocument();
  });

  it('marks home as active with exact match on root path', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    render(<CustomerTabNav tenantSlug="lavacar-bh" />);

    const nav = screen.getByRole('navigation', { name: 'customer-tabs' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"]')?.className).toContain(
      'border-blue-600',
    );
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"]')).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('does not mark home as active on a nested route', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account/bookings');
    render(<CustomerTabNav tenantSlug="lavacar-bh" />);

    const nav = screen.getByRole('navigation', { name: 'customer-tabs' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"]')?.className).toContain(
      'border-transparent',
    );
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')?.className).toContain(
      'border-blue-600',
    );
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"]')).not.toHaveAttribute(
      'aria-current',
    );
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it.each([
    '/lavacar-bh/my-account/recurring-schedules',
    '/lavacar-bh/my-account/recurring-schedules/abc-123',
    '/lavacar-bh/my-account/alerts',
    '/lavacar-bh/my-account/alerts/abc-123/cancel',
  ])('marks bookings as the active tab on "%s"', (pathname) => {
    vi.mocked(usePathname).mockReturnValue(pathname);
    render(<CustomerTabNav tenantSlug="lavacar-bh" />);

    const nav = screen.getByRole('navigation', { name: 'customer-tabs' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')?.className).toContain(
      'border-blue-600',
    );
    expect(nav.querySelector('a[href="/lavacar-bh/my-account"]')?.className).not.toContain(
      'border-blue-600',
    );
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')?.className).not.toContain(
      'border-blue-600',
    );
  });

  it('uses the provided tenantSlug in all href values', () => {
    render(<CustomerTabNav tenantSlug="outro-tenant" />);

    const nav = screen.getByRole('navigation', { name: 'customer-tabs' });
    expect(nav.querySelector('a[href="/outro-tenant/my-account"]')).toBeInTheDocument();
  });

  it('hides the loyalty tab for a tenant without LOYALTY', () => {
    render(<CustomerTabNav tenantSlug="lavacar-bh" entitledFeatures={['BOOKING']} />);

    const nav = screen.getByRole('navigation', { name: 'customer-tabs' });
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/bookings"]')).toBeInTheDocument();
    expect(nav.querySelector('a[href="/lavacar-bh/my-account/loyalty"]')).not.toBeInTheDocument();
  });

  it('shows every tab when the entitled features are unknown (negative guarantee)', () => {
    render(<CustomerTabNav tenantSlug="lavacar-bh" entitledFeatures={null} />);

    const nav = screen.getByRole('navigation', { name: 'customer-tabs' });
    expect(nav.querySelectorAll('a')).toHaveLength(3);
  });

  it('dirty_tab_click_is_taken_over_by_the_page', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    const interceptor = vi.fn(() => true);
    const { container } = renderUnderNavigationGuard(
      <CustomerTabNav tenantSlug="lavacar-bh" />,
      interceptor,
    );
    const link = container.querySelector('a[href="/lavacar-bh/my-account/bookings"]')!;

    expect(clickWasCancelled(link)).toBe(true);
    expect(interceptor).toHaveBeenCalledWith('/lavacar-bh/my-account/bookings');
  });

  it('clean_tab_click_navigates (negative guarantee)', () => {
    vi.mocked(usePathname).mockReturnValue('/lavacar-bh/my-account');
    const { container } = renderUnderNavigationGuard(
      <CustomerTabNav tenantSlug="lavacar-bh" />,
      () => false,
    );
    const link = container.querySelector('a[href="/lavacar-bh/my-account/bookings"]')!;

    expect(clickWasCancelled(link)).toBe(false);
  });
});
