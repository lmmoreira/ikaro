import { BillingErrorCode } from '@ikaro/types';
import { ApiError, extractProblemDetailShape } from '@/shared/lib/api/errors';

// Why `payment-link` refused (UC-119 A5). Every kind keeps the button enabled; the kinds differ in what
// the page offers next: `ADDRESS_REQUIRED` sends the manager to the Dados tab, the others only say so
// (the shared summary is read again after every call, so a charge that is no longer open disappears).
export type PayFailure =
  'NOT_PAYABLE' | 'PROVIDER_UNAVAILABLE' | 'ADDRESS_REQUIRED' | 'NOT_FOUND' | 'UNKNOWN';

const FAILURE_BY_CODE: Readonly<Record<string, PayFailure>> = {
  [BillingErrorCode.CHARGE_NOT_PAYABLE]: 'NOT_PAYABLE',
  [BillingErrorCode.PROVIDER_UNAVAILABLE]: 'PROVIDER_UNAVAILABLE',
  [BillingErrorCode.ADDRESS_REQUIRED]: 'ADDRESS_REQUIRED',
  [BillingErrorCode.CHARGE_NOT_FOUND]: 'NOT_FOUND',
};

export function payFailureOf(error: unknown): PayFailure {
  const code = extractProblemDetailShape(error)?.code;
  return (code !== undefined && FAILURE_BY_CODE[code]) || 'UNKNOWN';
}

// A `payment-return` report that never reached the backend (no answer, or a 5xx) is worth sending
// again: the backend records it once and a repeat writes nothing. A refusal (the `404` of a charge the
// tenant does not own) is final.
export function isRetryableReturnFailure(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}
