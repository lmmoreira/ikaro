import { BillingErrorCode } from '@ikaro/types/protocol/errors';
import { BillingDomainError } from './billing-domain.error';
import {
  IllegalPurgeJobTransitionError,
  PurgeInProgressError,
  PurgeJobInvariantError,
  PurgeNotAllowedError,
  PurgeProtectedError,
} from './purge.errors';

describe('purge errors (M27-S01)', () => {
  it.each([
    [new PurgeInProgressError(), BillingErrorCode.PURGE_IN_PROGRESS, 'PurgeInProgressError'],
    [new PurgeNotAllowedError(), BillingErrorCode.PURGE_NOT_ALLOWED, 'PurgeNotAllowedError'],
    [new PurgeProtectedError(), BillingErrorCode.PURGE_PROTECTED, 'PurgeProtectedError'],
  ])('%s carries its wire code and a name that survives the prototype chain', (err, code, name) => {
    expect(err).toBeInstanceOf(BillingDomainError);
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe(code);
    expect(err.name).toBe(name);
    expect(err.message).not.toBe('');
  });

  it('keeps a caller-supplied message', () => {
    expect(new PurgeInProgressError('job 7 is in flight').message).toBe('job 7 is in flight');
    expect(new PurgeNotAllowedError('suspend it first').message).toBe('suspend it first');
    expect(new PurgeProtectedError('owner tenant').message).toBe('owner tenant');
  });

  it('PurgeNotAllowedError carries the instant the tenant becomes eligible, or null', () => {
    const at = new Date('2026-12-11T12:00:00.000Z');
    expect(new PurgeNotAllowedError('too young', at).availableAt).toEqual(at);
    expect(new PurgeNotAllowedError('suspend it first').availableAt).toBeNull();
    expect(new PurgeNotAllowedError().availableAt).toBeNull();
  });

  it('IllegalPurgeJobTransitionError answers the concurrent-modification code and names the state', () => {
    const err = new IllegalPurgeJobTransitionError('COMPLETED', 'retry');

    expect(err).toBeInstanceOf(BillingDomainError);
    expect(err.code).toBe(BillingErrorCode.CONCURRENT_MODIFICATION);
    expect(err.name).toBe('IllegalPurgeJobTransitionError');
    expect(err.message).toBe('A COMPLETED purge job cannot retry');
    expect([err.from, err.action]).toEqual(['COMPLETED', 'retry']);
  });

  it('PurgeJobInvariantError is a domain-only guard with no wire code', () => {
    const err = new PurgeJobInvariantError('unknown purge participant "X"');

    expect(err).toBeInstanceOf(BillingDomainError);
    expect(err.name).toBe('PurgeJobInvariantError');
    expect(err.message).toBe('unknown purge participant "X"');
    expect('code' in err).toBe(false);
  });
});
