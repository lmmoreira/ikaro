import { describe, expect, it } from 'vitest';
import { ApiError, ForbiddenError } from '@/shared/lib/api/errors';
import { cancelFailureOf, reactivateFailureOf } from './billing-subscription-outcome';

function refused(status: number, code: string): ApiError {
  return new ApiError(status, 'detail', { code });
}

describe('cancelFailureOf', () => {
  it.each([
    ['already cancelling (A1)', refused(409, 'BILLING_ALREADY_CANCELLING'), 'STATE_CHANGED'],
    ['nothing left to cancel', refused(409, 'BILLING_CANCEL_NOT_ALLOWED'), 'STATE_CHANGED'],
    ['a retryable server error', refused(503, 'BILLING_PROVIDER_UNAVAILABLE'), 'FAILED'],
    ['an unknown code', refused(500, 'SOMETHING_ELSE'), 'FAILED'],
    ['no answer at all', new ApiError(0, 'Network Error'), 'FAILED'],
    ['a suspended tenant', new ForbiddenError('x', { code: 'TENANT_SUSPENDED' }), 'FAILED'],
    ['a plain error', new Error('boom'), 'FAILED'],
    ['something that is not an error', 'nope', 'FAILED'],
  ])('%s → %s', (_name, error, expected) => {
    expect(cancelFailureOf(error)).toBe(expected);
  });
});

describe('reactivateFailureOf', () => {
  it.each([
    [
      'provider unavailable (A3)',
      refused(503, 'BILLING_PROVIDER_UNAVAILABLE'),
      'PROVIDER_UNAVAILABLE',
    ],
    ['address required (A6)', refused(422, 'BILLING_ADDRESS_REQUIRED'), 'ADDRESS_REQUIRED'],
    ['not allowed (A7)', refused(409, 'BILLING_REACTIVATE_NOT_ALLOWED'), 'NOT_ALLOWED'],
    ['an unknown code', refused(500, 'SOMETHING_ELSE'), 'UNKNOWN'],
    ['no answer at all', new ApiError(0, 'Network Error'), 'UNKNOWN'],
    ['a plain error', new Error('boom'), 'UNKNOWN'],
    ['something that is not an error', undefined, 'UNKNOWN'],
  ])('%s → %s', (_name, error, expected) => {
    expect(reactivateFailureOf(error)).toBe(expected);
  });
});
