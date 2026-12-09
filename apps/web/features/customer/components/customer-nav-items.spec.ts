import { describe, expect, it } from 'vitest';
import {
  getCustomerNavItems,
  getNavIconClass,
  isCustomerNavActive,
  shouldShowCustomerBottomNav,
} from './customer-nav-items';

describe('getNavIconClass', () => {
  it('applies the size and color classes with full opacity when active', () => {
    expect(getNavIconClass('h-4 w-4', 'text-blue-600', true)).toBe(
      'h-4 w-4 shrink-0 text-blue-600 opacity-100',
    );
  });

  it('applies reduced opacity when inactive', () => {
    expect(getNavIconClass('h-4 w-4', 'text-blue-600', false)).toBe(
      'h-4 w-4 shrink-0 text-blue-600 opacity-60',
    );
  });
});

describe('shouldShowCustomerBottomNav', () => {
  it('shows the nav on the home tab route', () => {
    expect(shouldShowCustomerBottomNav('/lavacar-bh/my-account')).toBe(true);
  });

  it('shows the nav on the bookings tab route', () => {
    expect(shouldShowCustomerBottomNav('/lavacar-bh/my-account/bookings')).toBe(true);
  });

  it('shows the nav on the loyalty tab route', () => {
    expect(shouldShowCustomerBottomNav('/lavacar-bh/my-account/loyalty')).toBe(true);
  });

  it('hides the nav on a booking detail drill-down page', () => {
    expect(shouldShowCustomerBottomNav('/lavacar-bh/my-account/bookings/abc-123')).toBe(false);
  });

  it('hides the nav on the cancel confirmation page', () => {
    expect(shouldShowCustomerBottomNav('/lavacar-bh/my-account/bookings/abc-123/cancel')).toBe(
      false,
    );
  });

  it('hides the nav on the cancel error page', () => {
    expect(
      shouldShowCustomerBottomNav('/lavacar-bh/my-account/bookings/abc-123/cancel/error'),
    ).toBe(false);
  });

  // The two lists and everything under them are drill-downs reached from Agendamentos: they show a
  // topbar back, never the bar (negative guarantee; the tab's `activePaths` must not leak here).
  it.each([
    '/lavacar-bh/my-account/recurring-schedules',
    '/lavacar-bh/my-account/recurring-schedules/new',
    '/lavacar-bh/my-account/recurring-schedules/abc-123',
    '/lavacar-bh/my-account/recurring-schedules/abc-123/end',
    '/lavacar-bh/my-account/alerts',
    '/lavacar-bh/my-account/alerts/abc-123',
    '/lavacar-bh/my-account/alerts/abc-123/cancel',
  ])('hides the nav on the drill-down route "%s"', (pathname) => {
    expect(shouldShowCustomerBottomNav(pathname)).toBe(false);
  });

  // The tab routes are the registry's own items, so a new tab is covered without another edit.
  it('shows the nav on the page of every nav item, whatever the tenant holds', () => {
    for (const { href } of getCustomerNavItems('lavacar-bh')) {
      expect(shouldShowCustomerBottomNav(href)).toBe(true);
    }
  });

  it.each([
    '/',
    '',
    '/my-account/bookings',
    '/lavacar-bh',
    '/lavacar-bh/my-account/',
    '/a/b/my-account',
  ])('hides the nav outside any tenant account route: "%s"', (pathname) => {
    expect(shouldShowCustomerBottomNav(pathname)).toBe(false);
  });
});

describe('getCustomerNavItems', () => {
  const hrefs = (items: ReturnType<typeof getCustomerNavItems>) =>
    items.map((item) => item.href.split('/my-account')[1] || '/');

  it('shows every tab when the tenant features are unknown', () => {
    expect(hrefs(getCustomerNavItems('t'))).toEqual(['/', '/bookings', '/loyalty']);
    expect(hrefs(getCustomerNavItems('t', null))).toEqual(['/', '/bookings', '/loyalty']);
  });

  it('shows every tab when the tenant holds both features', () => {
    expect(hrefs(getCustomerNavItems('t', ['BOOKING', 'LOYALTY']))).toEqual([
      '/',
      '/bookings',
      '/loyalty',
    ]);
  });

  it('hides the loyalty tab for a tenant without LOYALTY', () => {
    expect(hrefs(getCustomerNavItems('t', ['BOOKING']))).toEqual(['/', '/bookings']);
  });

  it('hides the bookings tab for a tenant without BOOKING', () => {
    expect(hrefs(getCustomerNavItems('t', ['LOYALTY']))).toEqual(['/', '/loyalty']);
  });

  it('always keeps Início, even for a tenant holding none', () => {
    expect(hrefs(getCustomerNavItems('t', []))).toEqual(['/']);
  });
});

describe('isCustomerNavActive', () => {
  const [home, bookings, loyalty] = getCustomerNavItems('lavacar-bh');
  const homeHref = home.href;
  const activeTab = (pathname: string) =>
    [home, bookings, loyalty].filter((item) => isCustomerNavActive(pathname, item, homeHref));

  it.each([
    '/lavacar-bh/my-account/bookings',
    '/lavacar-bh/my-account/bookings/abc-123',
    '/lavacar-bh/my-account/recurring-schedules',
    '/lavacar-bh/my-account/recurring-schedules/new',
    '/lavacar-bh/my-account/recurring-schedules/abc-123/end',
    '/lavacar-bh/my-account/alerts',
    '/lavacar-bh/my-account/alerts/abc-123/cancel',
  ])('marks only Agendamentos active on "%s"', (pathname) => {
    expect(activeTab(pathname)).toEqual([bookings]);
  });

  it('marks Início active on its own page only, and Fidelidade on its page', () => {
    expect(activeTab('/lavacar-bh/my-account')).toEqual([home]);
    expect(activeTab('/lavacar-bh/my-account/loyalty')).toEqual([loyalty]);
  });

  it.each([
    '/lavacar-bh/my-account/alerts-extra',
    '/lavacar-bh/my-account/recurring-schedules-old',
    '/lavacar-bh/my-account/alert',
  ])(
    'does not mark Agendamentos active on the sibling route "%s" (segment boundary)',
    (pathname) => {
      expect(isCustomerNavActive(pathname, bookings, homeHref)).toBe(false);
    },
  );

  it('owns the lists of its own tenant only', () => {
    expect(isCustomerNavActive('/outro/my-account/alerts', bookings, homeHref)).toBe(false);
  });
});
