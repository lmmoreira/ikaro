import { describe, expect, it } from 'vitest';
import { ApiError, ForbiddenError } from '@/shared/lib/api/errors';
import { isRetryableReturnFailure, payFailureOf } from './billing-pay-outcome';

function refused(status: number, code: string): ApiError {
  return new ApiError(status, 'detail', { code });
}

describe('payFailureOf', () => {
  it.each([
    [refused(409, 'BILLING_CHARGE_NOT_PAYABLE'), 'NOT_PAYABLE'],
    [refused(503, 'BILLING_PROVIDER_UNAVAILABLE'), 'PROVIDER_UNAVAILABLE'],
    [refused(422, 'BILLING_ADDRESS_REQUIRED'), 'ADDRESS_REQUIRED'],
    [refused(404, 'BILLING_CHARGE_NOT_FOUND'), 'NOT_FOUND'],
    [refused(500, 'SOMETHING_ELSE'), 'UNKNOWN'],
    [new ApiError(0, 'Network Error'), 'UNKNOWN'],
    [new ForbiddenError('suspended', { code: 'TENANT_SUSPENDED' }), 'UNKNOWN'],
    [new Error('boom'), 'UNKNOWN'],
    ['not an error', 'UNKNOWN'],
  ])('maps %# to %s', (error, expected) => {
    expect(payFailureOf(error)).toBe(expected);
  });
});

describe('isRetryableReturnFailure', () => {
  it.each([
    ['no answer at all', new ApiError(0, 'Network Error'), true],
    ['a server failure', new ApiError(500, 'x'), true],
    ['a gateway failure', new ApiError(503, 'x'), true],
    ['a charge the tenant does not own', refused(404, 'BILLING_CHARGE_NOT_FOUND'), false],
    ['a refused request', new ApiError(400, 'x'), false],
    ['something that is not an API error', new Error('boom'), false],
  ])('%s: %s', (_name, error, expected) => {
    expect(isRetryableReturnFailure(error)).toBe(expected);
  });
});
