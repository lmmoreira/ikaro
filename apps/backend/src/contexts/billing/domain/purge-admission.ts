import type { PurgeReason } from '../../../shared/purge/purge-reason';
import { PURGE_MIN_SUSPENSION_HOURS } from './billing-constants';
import { PurgeNotAllowedError } from './errors/purge.errors';
import type { SubscriptionStatus, SuspensionReason } from './subscription.types';

/** The subscription facts an admission rule reads; the aggregate hands them over, never itself. */
export interface PurgeAdmissionFacts {
  status: SubscriptionStatus;
  suspendedAt: Date | null;
  exempt: boolean;
  suspensionReason: SuspensionReason | null;
  hasEverPaid: boolean;
}

/** Throws `PurgeNotAllowedError` when the tenant may not be purged for this reason, returns otherwise. */
export type PurgeAdmissionRule = (facts: PurgeAdmissionFacts, now: Date) => void;

const HOUR_MS = 60 * 60 * 1000;

/**
 * UC-147: the operator deletes a tenant that has been `SUSPENDED` (any reason) for at least
 * `PURGE_MIN_SUSPENSION_HOURS`. An exempt or active tenant is refused with no date (the operator
 * removes the exemption and suspends it first); a younger suspension is refused with the instant
 * it becomes eligible.
 */
const operatorRequest: PurgeAdmissionRule = (facts, now) => {
  if (facts.exempt) {
    throw new PurgeNotAllowedError(
      'An exempt tenant must lose its exemption and be suspended first',
    );
  }
  if (facts.status !== 'SUSPENDED' || facts.suspendedAt === null) {
    throw new PurgeNotAllowedError('The tenant must be suspended before it can be purged');
  }
  const availableAt = new Date(facts.suspendedAt.getTime() + PURGE_MIN_SUSPENSION_HOURS * HOUR_MS);
  if (now.getTime() < availableAt.getTime()) {
    throw new PurgeNotAllowedError('The tenant has not been suspended long enough', availableAt);
  }
};

/**
 * UC-141: the sweep requests the purge of a tenant the manager discarded: suspended with the reason
 * `SELF_DISCARD` for at least `PURGE_MIN_SUSPENSION_HOURS`, never paid and not exempt. A younger
 * discard is refused with the instant it becomes eligible; any other suspension reason is not a
 * discard and never admits (the 90/180-day rule is `SUSPENSION_AGE`'s).
 */
const selfServiceDiscard: PurgeAdmissionRule = (facts, now) => {
  if (facts.exempt || facts.hasEverPaid) {
    throw new PurgeNotAllowedError('Only a never-paid, non-exempt tenant can be discarded');
  }
  if (
    facts.status !== 'SUSPENDED' ||
    facts.suspensionReason !== 'SELF_DISCARD' ||
    facts.suspendedAt === null
  ) {
    throw new PurgeNotAllowedError('The tenant was not discarded by its manager');
  }
  const availableAt = new Date(facts.suspendedAt.getTime() + PURGE_MIN_SUSPENSION_HOURS * HOUR_MS);
  if (now.getTime() < availableAt.getTime()) {
    throw new PurgeNotAllowedError('The discard has not waited long enough', availableAt);
  }
};

/**
 * A reason whose complete rule depends on a story that is not built yet. It refuses every
 * tenant, so no incomplete rule can admit a request (M27-S13): the owner of the missing fact
 * replaces the entry (S22 for `SUSPENSION_AGE`).
 */
const notYetAvailable: PurgeAdmissionRule = () => {
  throw new PurgeNotAllowedError('This purge reason is not available yet');
};

/**
 * One rule per reason. The `Record` is exhaustive at compile time, so a new `PurgeReason` cannot
 * compile until it has a rule; `assertPurgeReasonAdmissible` also refuses a missing key at runtime.
 */
export const PURGE_ADMISSION_RULES: Readonly<Record<PurgeReason, PurgeAdmissionRule>> = {
  OPERATOR_REQUEST: operatorRequest,
  SUSPENSION_AGE: notYetAvailable,
  SELF_SERVICE_DISCARD: selfServiceDiscard,
};

export function assertPurgeReasonAdmissible(
  reason: PurgeReason,
  facts: PurgeAdmissionFacts,
  now: Date,
  rules: Readonly<Record<string, PurgeAdmissionRule | undefined>> = PURGE_ADMISSION_RULES,
): void {
  // An own-property lookup: `rules['toString']` would otherwise find the inherited function.
  const rule = Object.hasOwn(rules, reason) ? rules[reason] : undefined;
  if (typeof rule !== 'function') {
    throw new PurgeNotAllowedError(`No admission rule is registered for "${reason}"`);
  }
  rule(facts, now);
}
