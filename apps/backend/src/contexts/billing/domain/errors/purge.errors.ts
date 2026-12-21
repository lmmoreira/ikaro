import { BillingErrorCode } from '@ikaro/types/protocol/errors';
import type { DomainErrorShape } from '../../../../shared/domain/domain-error-shape';
import { BillingDomainError } from './billing-domain.error';

// The refusals of the tenant purge (M27, UC-147 / UC-141). They live beside, not inside,
// `billing-domain.error.ts`, which is at its file-length budget. The access decision and the refusal
// helper throw them (M27-S03); the coordinator and the operator routes do from M27-S13 on.

/** A purge is already requested for the tenant: a job is in flight, failed or completed. `409`. */
export class PurgeInProgressError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PURGE_IN_PROGRESS;

  constructor(message = 'A purge is already requested for this tenant') {
    super(message);
    this.name = 'PurgeInProgressError';
  }
}

/** The tenant's state does not allow the purge or the deactivation (for example still active). `409`. */
export class PurgeNotAllowedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PURGE_NOT_ALLOWED;

  /**
   * @param availableAt when the tenant becomes eligible (a suspension younger than the minimum age),
   *   or `null` when waiting does not help (an exempt or active tenant, a reason no rule admits yet).
   */
  constructor(
    message = 'The tenant cannot be purged in its current state',
    readonly availableAt: Date | null = null,
  ) {
    super(message);
    this.name = 'PurgeNotAllowedError';
  }
}

/**
 * UC-141: the manager's discard is refused because the tenant ever paid, is exempt, is suspended by
 * the operator (or is not in a state a discard applies to), or the rollout flag is off. `409`.
 */
export class DiscardNotAllowedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.DISCARD_NOT_ALLOWED;

  constructor(message = 'This tenant cannot be discarded') {
    super(message);
    this.name = 'DiscardNotAllowedError';
  }
}

/** The typed tenant slug of a discard (UC-141) or an operator delete (UC-147) is not the tenant's own. `400`. */
export class SlugConfirmationMismatchError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.SLUG_CONFIRMATION_MISMATCH;

  constructor(message = 'The typed slug does not match the tenant') {
    super(message);
    this.name = 'SlugConfirmationMismatchError';
  }
}

/** Ikaro's own tenant is never purged. `403`. */
export class PurgeProtectedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PURGE_PROTECTED;

  constructor(message = 'This tenant is protected and can never be purged') {
    super(message);
    this.name = 'PurgeProtectedError';
  }
}

/**
 * A `TenantPurgeJob` method was called from a status the transition table does not allow it from
 * (docs/DOMAIN_MODEL.md § TenantPurgeJob). Internal: it never reaches a client as a code of its
 * own, the Billing mapper answers `409` with the existing concurrent-modification code (a retry of
 * a job that is not `FAILED` is that conflict: M27-S15).
 */
export class IllegalPurgeJobTransitionError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.CONCURRENT_MODIFICATION;

  constructor(
    readonly from: string,
    readonly action: string,
  ) {
    super(`A ${from} purge job cannot ${action}`);
    this.name = 'IllegalPurgeJobTransitionError';
  }
}

/**
 * A purge step was built from a value no participant may send (an unknown participant, a count
 * that is not a non-negative integer, a `metadata` that is not a plain object). A
 * programming-contract guard like `ChargeInvariantError`: the only caller is the coordinator, fed
 * by the events our own participants publish, so no endpoint input reaches it.
 */
export class PurgeJobInvariantError extends BillingDomainError {
  constructor(message: string) {
    super(message);
    this.name = 'PurgeJobInvariantError';
  }
}
