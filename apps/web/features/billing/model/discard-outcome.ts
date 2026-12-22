import { BillingErrorCode } from '@ikaro/types';
import { extractProblemDetailShape } from '@/shared/lib/api/errors';

// What a refused discard means for the page (UC-141). The backend owns every rule and its typed errors
// pass through the BFF; the page only decides how to draw each one.
//
// - `NOT_ALLOWED`: the account cannot be discarded (ever paid, exempt, operator-suspended). The form is
//   replaced by the refusal, because trying again cannot help.
// - `PURGE_IN_PROGRESS`: an erase was already requested (the operator deleted the tenant a moment
//   earlier). Nothing the manager types changes it, but the message is the backend's own.
// - `SLUG_MISMATCH`: the server re-checked the typed slug (the client already blocks it).
// - `FAILED`: anything else (a retryable server error): the form stays filled and the same button retries.
export type DiscardFailure = 'NOT_ALLOWED' | 'PURGE_IN_PROGRESS' | 'SLUG_MISMATCH' | 'FAILED';

const DISCARD_FAILURE_BY_CODE: Readonly<Record<string, DiscardFailure>> = {
  [BillingErrorCode.DISCARD_NOT_ALLOWED]: 'NOT_ALLOWED',
  [BillingErrorCode.PURGE_IN_PROGRESS]: 'PURGE_IN_PROGRESS',
  [BillingErrorCode.SLUG_CONFIRMATION_MISMATCH]: 'SLUG_MISMATCH',
};

export function discardFailureOf(error: unknown): DiscardFailure {
  const code = extractProblemDetailShape(error)?.code;
  return (code !== undefined && DISCARD_FAILURE_BY_CODE[code]) || 'FAILED';
}

// The text the manager typed is the tenant's own slug, after the stray spaces of a paste are dropped.
// The comparison is exact and case-sensitive, like the backend's.
export function typedSlugOf(typed: string): string {
  return typed.trim();
}

export function slugMatches(typed: string, tenantSlug: string): boolean {
  return tenantSlug !== '' && typedSlugOf(typed) === tenantSlug;
}

// The field message appears only once something is typed and it does not match; an empty field is just
// "not yet", with the button blocked.
export function slugMismatchShown(typed: string, tenantSlug: string): boolean {
  return typed !== '' && !slugMatches(typed, tenantSlug);
}
