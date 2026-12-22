import { describe, expect, it } from 'vitest';
import { ApiError, ForbiddenError } from '@/shared/lib/api/errors';
import { discardFailureOf, slugMatches, slugMismatchShown, typedSlugOf } from './discard-outcome';

function refused(status: number, code: string): ApiError {
  return new ApiError(status, 'detail', { code });
}

describe('discardFailureOf', () => {
  it.each([
    [
      'ever paid, exempt or operator-suspended',
      refused(409, 'BILLING_DISCARD_NOT_ALLOWED'),
      'NOT_ALLOWED',
    ],
    ['a purge already requested', refused(409, 'BILLING_PURGE_IN_PROGRESS'), 'PURGE_IN_PROGRESS'],
    ['the server slug check', refused(400, 'BILLING_SLUG_CONFIRMATION_MISMATCH'), 'SLUG_MISMATCH'],
    ['a retryable server error', refused(503, 'BILLING_PROVIDER_UNAVAILABLE'), 'FAILED'],
    ['an unknown code', refused(500, 'SOMETHING_ELSE'), 'FAILED'],
    ['no answer at all', new ApiError(0, 'Network Error'), 'FAILED'],
    ['a suspended tenant', new ForbiddenError('x', { code: 'TENANT_SUSPENDED' }), 'FAILED'],
    ['a plain error', new Error('boom'), 'FAILED'],
    ['something that is not an error', 'nope', 'FAILED'],
  ])('%s → %s', (_name, error, expected) => {
    expect(discardFailureOf(error)).toBe(expected);
  });
});

describe('the typed slug', () => {
  it('matches the tenant slug exactly, ignoring the spaces of a paste', () => {
    expect(slugMatches('lavacar', 'lavacar')).toBe(true);
    expect(slugMatches('  lavacar ', 'lavacar')).toBe(true);
    expect(typedSlugOf('  lavacar ')).toBe('lavacar');
  });

  it.each(['', 'lava', 'Lavacar', 'lavacar-x'])('does not match %j', (typed) => {
    expect(slugMatches(typed, 'lavacar')).toBe(false);
  });

  it('never matches when the session carries no slug', () => {
    expect(slugMatches('', '')).toBe(false);
  });

  it('shows the mismatch message only for something typed that does not match', () => {
    expect(slugMismatchShown('', 'lavacar')).toBe(false);
    expect(slugMismatchShown('lava', 'lavacar')).toBe(true);
    expect(slugMismatchShown('lavacar', 'lavacar')).toBe(false);
  });
});
