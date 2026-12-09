import { BillingErrorCode } from '@ikaro/types';
import { extractProblemDetailShape } from '@/shared/lib/api/errors';

// What a refused cancel or reactivate means for the page (UC-133, UC-134).

// A cancel the backend refused because the state is no longer what the page read: a second click or
// another tab already scheduled it (`ALREADY_CANCELLING`, UC-133 A1), or there is nothing left to cancel
// (`CANCEL_NOT_ALLOWED`: suspended, exempt). Neither is an error to the manager: the real state is on
// the Resumo, so the page goes there. Any other failure keeps the page, with a retry.
export type CancelFailure = 'STATE_CHANGED' | 'FAILED';

const CANCEL_STATE_CHANGED: ReadonlySet<string> = new Set([
  BillingErrorCode.ALREADY_CANCELLING,
  BillingErrorCode.CANCEL_NOT_ALLOWED,
]);

export function cancelFailureOf(error: unknown): CancelFailure {
  const code = extractProblemDetailShape(error)?.code;
  return code !== undefined && CANCEL_STATE_CHANGED.has(code) ? 'STATE_CHANGED' : 'FAILED';
}

// Why `reactivate` refused. `PROVIDER_UNAVAILABLE` is retryable with the same button (A3);
// `ADDRESS_REQUIRED` sends the manager to the Dados tab (A6); `NOT_ALLOWED` is the 409 of an undo
// whose `cancelAt` just passed, an operator suspension or a purge (A7), so the summary is read again
// and the shared message says it cannot be done from here.
export type ReactivateFailure =
  'PROVIDER_UNAVAILABLE' | 'ADDRESS_REQUIRED' | 'NOT_ALLOWED' | 'UNKNOWN';

const REACTIVATE_FAILURE_BY_CODE: Readonly<Record<string, ReactivateFailure>> = {
  [BillingErrorCode.PROVIDER_UNAVAILABLE]: 'PROVIDER_UNAVAILABLE',
  [BillingErrorCode.ADDRESS_REQUIRED]: 'ADDRESS_REQUIRED',
  [BillingErrorCode.REACTIVATE_NOT_ALLOWED]: 'NOT_ALLOWED',
};

export function reactivateFailureOf(error: unknown): ReactivateFailure {
  const code = extractProblemDetailShape(error)?.code;
  return (code !== undefined && REACTIVATE_FAILURE_BY_CODE[code]) || 'UNKNOWN';
}
