import { BillingErrorCode, type BillingFeatureInUseBlocker } from '@ikaro/types';
import { ApiError, extractProblemDetailShape } from '@/shared/lib/api/errors';
import type { SupportedLocale } from '@/shared/lib/i18n/get-messages';
import { resolveErrorMessage } from '@/shared/lib/i18n/resolve-error-message';

// What a refused plan call (`preview` or `save`) says and what the page offers next (UC-136 A1, A5,
// A6, A9–A11). The message always comes from the error catalog by `code`, never from the response
// text; a failure with no code at all (the network, a gateway) has no message here and the caller
// says the generic "could not save", keeping the selection.
export interface PlanFailure {
  readonly code: string | undefined;
  readonly message: string | null;
  // The billing address is missing (A10): the pane links to the Dados tab.
  readonly addressRequired: boolean;
  // Removing BOOKING is blocked by live commitments (A11): the counts and the day the removal takes
  // effect, which the Booking row names beside its switch.
  readonly inUse: PlanInUse | null;
}

export interface PlanInUse {
  readonly bookings: number;
  readonly recurringSchedules: number;
  readonly effectiveFrom: string;
  // What blocks the removal: at most 10, bookings first, each an id and a day, never customer data.
  readonly blockers: readonly BillingFeatureInUseBlocker[];
}

function blockersOf(error: unknown): readonly BillingFeatureInUseBlocker[] {
  const data =
    error instanceof ApiError ? (error.data as { blockers?: unknown } | undefined) : undefined;
  return Array.isArray(data?.blockers) ? (data.blockers as BillingFeatureInUseBlocker[]) : [];
}

function inUseOf(
  params: Readonly<Record<string, string | number>> | undefined,
  blockers: readonly BillingFeatureInUseBlocker[],
): PlanInUse | null {
  if (params === undefined) return null;
  const { bookings, recurringSchedules, effectiveFrom } = params;
  if (
    typeof bookings !== 'number' ||
    typeof recurringSchedules !== 'number' ||
    typeof effectiveFrom !== 'string'
  ) {
    return null;
  }
  return { bookings, recurringSchedules, effectiveFrom, blockers };
}

// `formatDay` writes a `YYYY-MM-DD` day the way the page writes dates: the message carries the date a
// manager reads, not the wire format.
export function describePlanFailure(
  error: unknown,
  locale: SupportedLocale,
  formatDay: (isoDay: string) => string,
): PlanFailure {
  const shape = extractProblemDetailShape(error);
  const code = shape?.code;
  if (code === undefined) return { code, message: null, addressRequired: false, inUse: null };

  const inUse =
    code === BillingErrorCode.FEATURE_IN_USE ? inUseOf(shape?.params, blockersOf(error)) : null;
  const params =
    inUse === null
      ? (shape?.params ?? {})
      : { ...shape?.params, effectiveFrom: formatDay(inUse.effectiveFrom) };
  return {
    code,
    message: resolveErrorMessage(code, locale, params),
    addressRequired: code === BillingErrorCode.ADDRESS_REQUIRED,
    inUse,
  };
}

// Whether a failed save may have gone through anyway: no answer reached the page (the network, a
// timeout) or the server failed. The save commits before it answers, so a 5xx can follow a committed
// plan (the reads that build the response run after the commit); only a refusal (4xx) says nothing
// changed.
export function isUnknownSaveOutcome(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status >= 500;
}

// A quote the server refused because the selection itself is invalid is final until the selection
// changes; any other failure (the network, a 5xx) is worth another try.
export function isRetryablePlanFailure(error: unknown): boolean {
  return error instanceof ApiError ? error.status === 0 || error.status >= 500 : true;
}
