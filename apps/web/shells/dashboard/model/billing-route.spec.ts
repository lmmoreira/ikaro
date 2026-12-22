import { describe, expect, it } from 'vitest';
import {
  isBillingCancelRoute,
  isBillingDiscardRoute,
  isBillingSectionRoute,
} from './billing-route';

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
    '/dashboard/billing?tab=charges',
    '/dashboard/billing/cancelled',
    '/dashboard/billingcancel',
    '/dashboard/team/cancel',
    '',
  ])('does not match %s', (pathname) => {
    expect(isBillingCancelRoute(pathname)).toBe(false);
  });
});

describe('isBillingDiscardRoute', () => {
  it.each(['/dashboard/billing/discard', '/dashboard/billing/discard/'])(
    'matches the discard page %s',
    (pathname) => {
      expect(isBillingDiscardRoute(pathname)).toBe(true);
    },
  );

  it.each([
    '/dashboard/billing',
    '/dashboard/billing/cancel',
    '/dashboard/billing/discarded',
    '/dashboard/billingdiscard',
    '/dashboard/team/discard',
    '',
  ])('does not match %s', (pathname) => {
    expect(isBillingDiscardRoute(pathname)).toBe(false);
  });
});

describe('isBillingSectionRoute', () => {
  it.each([
    '/dashboard/billing',
    '/dashboard/billing/',
    '/dashboard/billing/cancel',
    '/dashboard/billing/discard',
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
