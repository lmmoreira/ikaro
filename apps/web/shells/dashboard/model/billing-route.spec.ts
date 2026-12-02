import { describe, expect, it } from 'vitest';
import { isBillingCancelRoute } from './billing-route';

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
