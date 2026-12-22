import { describe, expect, it } from 'vitest';
import { PAGE_TITLE_KEYS, resolveTopbarRouteState } from './topbar-route';

// `topbar-route.ts` had no spec of its own (the Topbar component spec drives it). Translators here
// echo the key, so a case states which key a route resolves to without depending on the copy.
const echo = ((key: string) => key) as never;

function resolve(pathname: string, returnTo: string | null = null) {
  return resolveTopbarRouteState({
    pathname,
    commonBackLabel: 'Voltar',
    dashboardT: echo,
    servicesT: echo,
    teamT: echo,
    bookingT: echo,
    newBookingT: echo,
    resourcesT: echo,
    schedulingExceptionsT: echo,
    recurringApprovalT: echo,
    newRecurringT: echo,
    returnTo,
  });
}

describe('PAGE_TITLE_KEYS', () => {
  it('titles the billing page with the Assinatura nav label', () => {
    expect(PAGE_TITLE_KEYS).toContainEqual(['/dashboard/billing', 'nav.billing']);
  });
});

describe('resolveTopbarRouteState: the billing section (M26-S27)', () => {
  it.each(['/dashboard/billing', '/dashboard/billing?tab=charges'])(
    'titles %s "Assinatura" with no back link (a top-level page)',
    (pathname) => {
      const state = resolve(pathname);

      expect(state.pageTitle).toBe('nav.billing');
      expect(state.backHref).toBeNull();
    },
  );

  it.each(['/dashboard/billing/cancel', '/dashboard/billing/cancel/'])(
    'gives the cancel page %s its own title and a back link to the billing page',
    (pathname) => {
      const state = resolve(pathname);

      expect(state.pageTitle).toBe('billing.cancel.pageTitle');
      expect(state.backHref).toBe('/dashboard/billing');
      expect(state.backLabel).toBe('nav.billing');
    },
  );

  it.each(['/dashboard/billing/discard', '/dashboard/billing/discard/'])(
    'gives the discard page %s its own title and a back link to the billing page',
    (pathname) => {
      const state = resolve(pathname);

      expect(state.pageTitle).toBe('billing.discard.pageTitle');
      expect(state.backHref).toBe('/dashboard/billing');
      expect(state.backLabel).toBe('nav.billing');
    },
  );

  it('keeps a page-provided return link only where the route has none of its own', () => {
    expect(resolve('/dashboard/billing', '/dashboard/bookings').backHref).toBe(
      '/dashboard/bookings',
    );
    expect(resolve('/dashboard/billing/cancel', '/dashboard/bookings').backHref).toBe(
      '/dashboard/billing',
    );
  });
});

describe('resolveTopbarRouteState: the other sections still resolve as before', () => {
  it.each([
    ['/dashboard/team', 'nav.team'],
    ['/dashboard/settings', 'nav.settings'],
    ['/dashboard/hotsite', 'nav.hotsite'],
    ['/dashboard/somewhere-new', 'topbar.defaultTitle'],
  ])('titles %s with %s', (pathname, key) => {
    expect(resolve(pathname).pageTitle).toBe(key);
  });
});

describe('resolveTopbarRouteState: "Somente Ikaro" (M26-S42)', () => {
  it.each([
    ['/dashboard/platform/accounts', 'nav.platformAccounts'],
    ['/dashboard/platform/prices', 'nav.platformPrices'],
  ])('titles the list %s with its nav label and no back link', (pathname, title) => {
    const state = resolve(pathname);

    expect(state.pageTitle).toBe(title);
    expect(state.backHref).toBeNull();
  });

  it.each(['suspend', 'unsuspend', 'grace', 'exempt'])(
    'gives the account %s page its own title and a back link to Contas',
    (action) => {
      const state = resolve(
        `/dashboard/platform/accounts/0197b0a0-0000-7000-8000-0000000000a1/${action}`,
      );

      expect(state.pageTitle).toBe(`platform.accounts.${action}.pageTitle`);
      expect(state.backHref).toBe('/dashboard/platform/accounts');
      expect(state.backLabel).toBe('nav.platformAccounts');
    },
  );

  it.each([
    ['/dashboard/platform/prices/adjust', 'adjust'],
    ['/dashboard/platform/prices/new', 'new'],
    ['/dashboard/platform/prices/HOTSITE/BR/STANDARD/schedule', 'schedule'],
    ['/dashboard/platform/prices/CHATBOT/BR/PLUS/unselect', 'unselect'],
  ])('gives %s its own title and a back link to Preços', (pathname, action) => {
    const state = resolve(pathname);

    expect(state.pageTitle).toBe(`platform.prices.${action}.pageTitle`);
    expect(state.backHref).toBe('/dashboard/platform/prices');
    expect(state.backLabel).toBe('nav.platformPrices');
  });
});
