import { describe, expect, it } from 'vitest';
import { isBillingCancelRoute, isBillingSectionRoute } from './billing-route';

describe('isBillingCancelRoute', () => {
  it.each(['/dashboard/billing/cancel', '/dashboard/billing/cancel/'])(
    'matches the cancel page %s',
    (pathname) => {
      expect(isBillingCancelRoute(pathname)).toBe(true);
    },
  );

  it.each([
    '/dashboard/billing',
    '/dashboard/billing/',
    '/dashboard/billing?tab=cobrancas',
    '/dashboard/billing/cancelled',
    '/dashboard/billingcancel',
    '/dashboard/team/cancel',
    '',
  ])('does not match %s', (pathname) => {
    expect(isBillingCancelRoute(pathname)).toBe(false);
  });
});

describe('isBillingSectionRoute', () => {
  it.each([
    '/dashboard/billing',
    '/dashboard/billing/',
    '/dashboard/billing/cancel',
    '/dashboard/billing/history',
    '/dashboard/billing/cancel/confirm',
  ])('matches %s, the page and every route under it', (pathname) => {
    expect(isBillingSectionRoute(pathname)).toBe(true);
  });

  it.each([
    '/dashboard/billing-other',
    '/dashboard/billingx',
    '/dashboard/bookings',
    '/dashboard/team/billing',
    '/dashboard',
    '',
  ])('does not match %s', (pathname) => {
    expect(isBillingSectionRoute(pathname)).toBe(false);
  });
});
