import { describe, expect, it } from 'vitest';
import {
  isPlatformDrillDownRoute,
  matchPlatformRoute,
  resolvePlatformCreateAction,
} from './platform-route';

const TENANT = '0197b0a0-0000-7000-8000-0000000000a1';

describe('matchPlatformRoute', () => {
  it('recognizes the two lists', () => {
    expect(matchPlatformRoute('/dashboard/platform/accounts')).toEqual({ kind: 'accounts' });
    expect(matchPlatformRoute('/dashboard/platform/prices/')).toEqual({ kind: 'prices' });
  });

  it.each(['suspend', 'unsuspend', 'grace', 'exempt'] as const)('reads the %s page', (action) => {
    expect(matchPlatformRoute(`/dashboard/platform/accounts/${TENANT}/${action}`)).toEqual({
      kind: 'accountAction',
      tenantId: TENANT,
      action,
    });
  });

  it.each(['adjust', 'new'] as const)('reads the bulk %s page', (action) => {
    expect(matchPlatformRoute(`/dashboard/platform/prices/${action}`)).toEqual({
      kind: 'priceAction',
      action,
    });
  });

  it.each(['schedule', 'unselect'] as const)('reads the %s page of one price', (action) => {
    expect(matchPlatformRoute(`/dashboard/platform/prices/HOTSITE/BR/STANDARD/${action}`)).toEqual({
      kind: 'priceAction',
      action,
    });
  });

  it.each([
    '/dashboard/platform',
    '/dashboard/platform/accounts/' + TENANT,
    `/dashboard/platform/accounts/${TENANT}/delete`,
    '/dashboard/platform/prices/HOTSITE/BR/STANDARD',
    '/dashboard/platform/prices/HOTSITE/BR/schedule',
    '/dashboard/platform-other/accounts',
    '/dashboard/billing',
  ])('NEGATIVE: %s is not a platform page', (path) => {
    expect(matchPlatformRoute(path)).toBeNull();
  });
});

describe('isPlatformDrillDownRoute', () => {
  it('is true for every page that acts on one thing, false for the lists', () => {
    expect(isPlatformDrillDownRoute(`/dashboard/platform/accounts/${TENANT}/suspend`)).toBe(true);
    expect(isPlatformDrillDownRoute('/dashboard/platform/prices/adjust')).toBe(true);
    expect(
      isPlatformDrillDownRoute('/dashboard/platform/prices/HOTSITE/BR/STANDARD/unselect'),
    ).toBe(true);
    expect(isPlatformDrillDownRoute('/dashboard/platform/accounts')).toBe(false);
    expect(isPlatformDrillDownRoute('/dashboard/platform/prices')).toBe(false);
    expect(isPlatformDrillDownRoute('/dashboard/team/invite')).toBe(false);
  });
});

describe('resolvePlatformCreateAction', () => {
  it('offers "Novo preço" on the prices list only', () => {
    expect(resolvePlatformCreateAction('/dashboard/platform/prices', 'Novo preço')).toEqual({
      href: '/dashboard/platform/prices/new',
      label: 'Novo preço',
    });
    expect(resolvePlatformCreateAction('/dashboard/platform/accounts', 'Novo preço')).toBeNull();
    expect(resolvePlatformCreateAction('/dashboard/platform/prices/new', 'Novo preço')).toBeNull();
  });
});
