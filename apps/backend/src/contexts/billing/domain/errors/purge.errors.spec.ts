import { BillingErrorCode } from '@ikaro/types/protocol/errors';
import { BillingDomainError } from './billing-domain.error';
import { PurgeInProgressError, PurgeNotAllowedError, PurgeProtectedError } from './purge.errors';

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
});
