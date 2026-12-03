// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePaymentReturn, rememberPaymentStarted } from './payment-return-marker';

const TENANT = 'tenant-a';
const CHARGE = '10000000-0000-4000-8000-000000000001';
const OTHER_CHARGE = '10000000-0000-4000-8000-000000000002';
const KEY = `billing.payReturn:${TENANT}`;

function visit(search: string, hash = ''): void {
  globalThis.history.replaceState(null, '', `/dashboard/billing${search}${hash}`);
}

beforeEach(() => {
  globalThis.sessionStorage.clear();
  visit('');
});

afterEach(() => vi.restoreAllMocks());

describe('rememberPaymentStarted', () => {
  it('stores the charge under a tenant-scoped key', () => {
    rememberPaymentStarted(TENANT, CHARGE);

    expect(globalThis.sessionStorage.getItem(KEY)).toBe(CHARGE);
  });

  it('does not throw when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() => rememberPaymentStarted(TENANT, CHARGE)).not.toThrow();
  });
});

describe('consumePaymentReturn', () => {
  it('returns the charge of ?payment=return&charge= and strips both parameters', () => {
    visit(`?payment=return&charge=${CHARGE}`);

    expect(consumePaymentReturn(TENANT)).toBe(CHARGE);
    expect(globalThis.location.search).toBe('');
  });

  it('keeps ?tab= and the hash when it strips the return parameters', () => {
    visit(`?tab=cobrancas&payment=return&charge=${CHARGE}`, '#top');

    consumePaymentReturn(TENANT);

    expect(globalThis.location.search).toBe('?tab=cobrancas');
    expect(globalThis.location.hash).toBe('#top');
  });

  it('returns the stored marker when the address carries nothing, and clears it', () => {
    rememberPaymentStarted(TENANT, CHARGE);

    expect(consumePaymentReturn(TENANT)).toBe(CHARGE);
    expect(globalThis.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('is single-use: the second read finds nothing (a reload or a second effect run)', () => {
    visit(`?payment=return&charge=${CHARGE}`);
    rememberPaymentStarted(TENANT, CHARGE);

    expect(consumePaymentReturn(TENANT)).toBe(CHARGE);
    expect(consumePaymentReturn(TENANT)).toBeNull();
  });

  it('reports one charge when the address and the marker name the same one', () => {
    visit(`?payment=return&charge=${CHARGE}`);
    rememberPaymentStarted(TENANT, CHARGE);

    expect(consumePaymentReturn(TENANT)).toBe(CHARGE);
    expect(globalThis.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('prefers the charge in the address over a marker for another charge, and clears both', () => {
    visit(`?payment=return&charge=${CHARGE}`);
    rememberPaymentStarted(TENANT, OTHER_CHARGE);

    expect(consumePaymentReturn(TENANT)).toBe(CHARGE);
    expect(globalThis.sessionStorage.getItem(KEY)).toBeNull();
    expect(globalThis.location.search).toBe('');
  });

  it('ignores a charge that is not a UUID and falls back to the marker', () => {
    visit('?payment=return&charge=../../x');
    rememberPaymentStarted(TENANT, CHARGE);

    expect(consumePaymentReturn(TENANT)).toBe(CHARGE);
    expect(globalThis.location.search).toBe('');
  });

  it('returns nothing for a non-UUID charge with no marker, and still strips the address', () => {
    visit('?payment=return&charge=../../x');

    expect(consumePaymentReturn(TENANT)).toBeNull();
    expect(globalThis.location.search).toBe('');
  });

  it('ignores a charge without ?payment=return', () => {
    visit(`?charge=${CHARGE}`);

    expect(consumePaymentReturn(TENANT)).toBeNull();
  });

  it('leaves an address with no return parameters untouched', () => {
    visit('?tab=dados');
    const replace = vi.spyOn(globalThis.history, 'replaceState');

    expect(consumePaymentReturn(TENANT)).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("does not read another tenant's marker (named: a tenant switch in one tab)", () => {
    rememberPaymentStarted('tenant-b', CHARGE);

    expect(consumePaymentReturn(TENANT)).toBeNull();
    expect(globalThis.sessionStorage.getItem('billing.payReturn:tenant-b')).toBe(CHARGE);
  });

  it('treats a marker that is not a UUID as no marker', () => {
    globalThis.sessionStorage.setItem(KEY, 'not-a-charge');

    expect(consumePaymentReturn(TENANT)).toBeNull();
  });

  it('treats storage that throws as no marker', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    visit(`?payment=return&charge=${CHARGE}`);

    expect(consumePaymentReturn(TENANT)).toBe(CHARGE);
  });
});
