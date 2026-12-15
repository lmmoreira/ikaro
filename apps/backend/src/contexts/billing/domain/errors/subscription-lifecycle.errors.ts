import { BillingErrorCode } from '@ikaro/types/protocol/errors';
import type { DomainErrorShape } from '../../../../shared/domain/domain-error-shape';
import { BillingDomainError } from './billing-domain.error';

// The manager's cancel and reactivate refusals (M26-S20, UC-133 / UC-134), 409 each. They live
// beside, not inside, `billing-domain.error.ts`, which is at its file-length budget.

/** The manager cancelled a subscription whose cancellation is already scheduled (UC-133 A1). `409`. */
export class AlreadyCancellingError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.ALREADY_CANCELLING;

  constructor() {
    super('The subscription is already scheduled to be cancelled');
    this.name = 'AlreadyCancellingError';
  }
}

/** Why a cancel is refused: there is nothing to cancel (UC-133). */
export type CancelNotAllowedReason = 'SUSPENDED' | 'EXEMPT';

/** A `SUSPENDED` or `exempt` subscription has nothing to cancel (UC-133). `409`. */
export class CancelNotAllowedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.CANCEL_NOT_ALLOWED;

  constructor(readonly reason: CancelNotAllowedReason) {
    super(`The subscription cannot be cancelled: ${reason}`);
    this.name = 'CancelNotAllowedError';
  }
}

/** Why a reactivate is refused (UC-134). `PURGED`: the tenant's purge is `COMPLETED` (M27). */
export type ReactivateNotAllowedReason =
  'OPERATOR_SUSPENSION' | 'NOTHING_TO_REACTIVATE' | 'CANCELLATION_DUE' | 'PURGED';

/**
 * The manager's reactivate has nothing to do or is not theirs to do: an `OPERATOR` suspension is
 * lifted only by the operator, a subscription that is neither cancelling nor suspended has nothing
 * to reactivate, and a cancellation whose date has passed can no longer be undone: the paid period is
 * over, so the manager reactivates once the sweep has suspended it, through the recovery charge
 * (UC-134). Distinct from `UnsuspendNotAllowedError`, the operator route's. `409`.
 */
export class ReactivateNotAllowedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.REACTIVATE_NOT_ALLOWED;

  constructor(readonly reason: ReactivateNotAllowedReason) {
    super(`The subscription cannot be reactivated: ${reason}`);
    this.name = 'ReactivateNotAllowedError';
  }
}
