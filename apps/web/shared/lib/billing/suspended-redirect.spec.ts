import { describe, expect, it } from 'vitest';
import { resolveSuspendedPageRedirect, resolveSuspendedRedirect } from './suspended-redirect';
import type { TenantAccess } from './tenant-access';

const SUSPENDED: TenantAccess = { operational: false, features: [] };
const OPERATIONAL: TenantAccess = { operational: true, features: ['HOTSITE'] };

describe('resolveSuspendedRedirect', () => {
  // UC-121: a suspended manager works in the billing page and nowhere else.
  it.each([
    '/dashboard/bookings',
    '/dashboard/settings',
    '/dashboard/loyalty/abc',
    '/dashboard/scheduling-exceptions',
    '/dashboard/team/invite',
  ])('sends a suspended MANAGER from %s to the billing page', (pathname) => {
    expect(resolveSuspendedRedirect({ access: SUSPENDED, pathname, role: 'MANAGER' })).toBe(
      '/dashboard/billing',
    );
  });

  it.each([
    '/dashboard/bookings',
    '/dashboard/settings',
    '/dashboard/loyalty/abc',
    '/dashboard/scheduling-exceptions',
  ])('sends a suspended STAFF member from %s to the notice', (pathname) => {
    expect(resolveSuspendedRedirect({ access: SUSPENDED, pathname, role: 'STAFF' })).toBe(
      '/dashboard/suspended',
    );
  });

  it('leaves the manager on the billing page, so the redirect cannot loop', () => {
    const target = resolveSuspendedRedirect({
      access: SUSPENDED,
      pathname: '/dashboard/bookings',
      role: 'MANAGER',
    });

    expect(
      resolveSuspendedRedirect({ access: SUSPENDED, pathname: target ?? '', role: 'MANAGER' }),
    ).toBeNull();
  });

  it.each(['/dashboard/suspended', '/dashboard/login', '/dashboard/login/'])(
    'does not redirect from %s, so it cannot loop',
    (pathname) => {
      expect(resolveSuspendedRedirect({ access: SUSPENDED, pathname, role: 'MANAGER' })).toBeNull();
    },
  );

  // The loop guard of the billing page (M26-S27): the one place a suspended manager works.
  it.each(['/dashboard/billing', '/dashboard/billing/', '/dashboard/billing/cancel'])(
    'does not redirect a suspended MANAGER away from %s',
    (pathname) => {
      expect(resolveSuspendedRedirect({ access: SUSPENDED, pathname, role: 'MANAGER' })).toBeNull();
    },
  );

  it('still redirects STAFF from the billing page: the guard is for the manager only', () => {
    expect(
      resolveSuspendedRedirect({
        access: SUSPENDED,
        pathname: '/dashboard/billing',
        role: 'STAFF',
      }),
    ).toBe('/dashboard/suspended');
  });

  it('matches whole path segments, so a look-alike route is still redirected', () => {
    expect(
      resolveSuspendedRedirect({
        access: SUSPENDED,
        pathname: '/dashboard/billingreports',
        role: 'MANAGER',
      }),
    ).toBe('/dashboard/billing');
  });

  it('does not redirect an operational tenant', () => {
    expect(
      resolveSuspendedRedirect({
        access: OPERATIONAL,
        pathname: '/dashboard/bookings',
        role: 'STAFF',
      }),
    ).toBeNull();
  });

  it('does not redirect when the access read failed (fail open)', () => {
    expect(
      resolveSuspendedRedirect({ access: null, pathname: '/dashboard/bookings', role: 'MANAGER' }),
    ).toBeNull();
  });

  it('still redirects when the pathname is unknown (no x-pathname header)', () => {
    expect(resolveSuspendedRedirect({ access: SUSPENDED, pathname: '', role: 'MANAGER' })).toBe(
      '/dashboard/billing',
    );
    expect(resolveSuspendedRedirect({ access: SUSPENDED, pathname: '', role: 'STAFF' })).toBe(
      '/dashboard/suspended',
    );
  });
});

describe('resolveSuspendedPageRedirect', () => {
  it('keeps a user of a suspended tenant on the notice', () => {
    expect(resolveSuspendedPageRedirect({ access: SUSPENDED })).toBeNull();
  });

  it('sends a user of an operational tenant back to the dashboard', () => {
    expect(resolveSuspendedPageRedirect({ access: OPERATIONAL })).toBe('/dashboard');
  });

  it('sends the user home when the access read failed', () => {
    expect(resolveSuspendedPageRedirect({ access: null })).toBe('/dashboard');
  });
});
