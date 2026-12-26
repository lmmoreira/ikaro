import type { PurgeReason } from '../../../shared/purge/purge-reason';
import { PURGE_MIN_SUSPENSION_HOURS, PURGE_WARNING_DAYS } from './billing-constants';
import {
  PurgeInProgressError,
  PurgeNotAllowedError,
  PurgeProtectedError,
} from './errors/purge.errors';
import type { SubscriptionStatus, SuspensionReason } from './subscription.types';

/** The subscription facts an admission rule reads; the aggregate hands them over, never itself. */
export interface PurgeAdmissionFacts {
  status: SubscriptionStatus;
  suspendedAt: Date | null;
  exempt: boolean;
  suspensionReason: SuspensionReason | null;
  hasEverPaid: boolean;
  /** `suspendedAt` + 90 days (never paid) or 180 (paid at least once), or + 24 h for a discard; null while not suspended. */
  nominalPurgeAt: Date | null;
  /** When the seven-day warning was handed to Notification; null before it. */
  purgeWarnedAt: Date | null;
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
 * UC-132: the sweep requests the purge of a tenant suspended for its 90 or 180 days (any suspension
 * reason but a discard, which is `SELF_SERVICE_DISCARD`'s) once the seven-day warning was marked and
 * is itself at least seven days old: the effective date is the later of the nominal deadline and the
 * mark plus seven days. Age alone never admits, so a tenant overdue when the sweep first runs is warned
 * that day and purged seven days later. A missing warning refuses with no date: the sweep marks it first.
 */
const suspensionAge: PurgeAdmissionRule = (facts, now) => {
  if (facts.exempt) {
    throw new PurgeNotAllowedError('An exempt tenant is never purged by the clean-up');
  }
  if (
    facts.status !== 'SUSPENDED' ||
    facts.suspendedAt === null ||
    facts.nominalPurgeAt === null ||
    facts.suspensionReason === 'SELF_DISCARD'
  ) {
    throw new PurgeNotAllowedError('The tenant is not suspended for the clean-up');
  }
  if (facts.purgeWarnedAt === null) {
    throw new PurgeNotAllowedError('The tenant has not been warned yet');
  }
  const afterWarning = facts.purgeWarnedAt.getTime() + PURGE_WARNING_DAYS * 24 * HOUR_MS;
  const availableAt = new Date(Math.max(facts.nominalPurgeAt.getTime(), afterWarning));
  if (now.getTime() < availableAt.getTime()) {
    throw new PurgeNotAllowedError('The tenant has not waited long enough', availableAt);
  }
};

/**
 * One rule per reason. The `Record` is exhaustive at compile time, so a new `PurgeReason` cannot
 * compile until it has a rule; `assertPurgeReasonAdmissible` also refuses a missing key at runtime.
 */
export const PURGE_ADMISSION_RULES: Readonly<Record<PurgeReason, PurgeAdmissionRule>> = {
  OPERATOR_REQUEST: operatorRequest,
  SUSPENSION_AGE: suspensionAge,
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

/** The facts the whole admission needs: the reason's facts plus the two checks that precede its rule. */
export interface PurgeRequestFacts extends PurgeAdmissionFacts {
  /** `subscriptions.purge_requested_at`: set for good by the first request, whatever became of its job. */
  purgeRequestedAt: Date | null;
  /** Ikaro's own tenant (resolved by the caller from `PlatformOwnerPolicy`; this module never reads configuration). */
  isPlatformOwner: boolean;
}

/**
 * The one admission sequence (UC-132, UC-147): Ikaro's own tenant (`PurgeProtectedError`), then a
 * purge already requested, whatever became of its job (`PurgeInProgressError`), then the reason's
 * own rule (`PurgeNotAllowedError`). `Subscription.assertPurgeAdmissible` (the request, under B-R1)
 * and `operatorDeleteAvailability` (the operator list's `canDelete`) both call it, so the button
 * and the refusal can never disagree.
 */
export function assertPurgeRequestable(
  reason: PurgeReason,
  facts: PurgeRequestFacts,
  now: Date,
): void {
  if (facts.isPlatformOwner) throw new PurgeProtectedError();
  if (facts.purgeRequestedAt !== null) throw new PurgeInProgressError();
  assertPurgeReasonAdmissible(reason, facts, now);
}

/** What `OPERATOR_REQUEST` reads: the other reasons' facts (`nominalPurgeAt`, `purgeWarnedAt`) are not needed. */
export type OperatorDeleteFacts = Pick<
  PurgeRequestFacts,
  | 'status'
  | 'suspendedAt'
  | 'exempt'
  | 'suspensionReason'
  | 'hasEverPaid'
  | 'purgeRequestedAt'
  | 'isPlatformOwner'
>;

export interface OperatorDeleteAvailability {
  canDelete: boolean;
  /** The instant a too-young suspension becomes eligible; `null` when waiting does not help or it is allowed now. */
  availableAt: Date | null;
}

/** The operator list's answer to "may this tenant be deleted now?": `assertPurgeRequestable('OPERATOR_REQUEST')` without throwing. */
export function operatorDeleteAvailability(
  facts: OperatorDeleteFacts,
  now: Date,
): OperatorDeleteAvailability {
  try {
    assertPurgeRequestable(
      'OPERATOR_REQUEST',
      { ...facts, nominalPurgeAt: null, purgeWarnedAt: null },
      now,
    );
    return { canDelete: true, availableAt: null };
  } catch (err: unknown) {
    if (err instanceof PurgeNotAllowedError) {
      return { canDelete: false, availableAt: err.availableAt };
    }
    if (err instanceof PurgeProtectedError || err instanceof PurgeInProgressError) {
      return { canDelete: false, availableAt: null };
    }
    throw err;
  }
}
