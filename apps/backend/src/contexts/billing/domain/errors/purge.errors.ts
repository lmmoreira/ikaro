import { BillingErrorCode } from '@ikaro/types/protocol/errors';
import type { DomainErrorShape } from '../../../../shared/domain/domain-error-shape';
import { BillingDomainError } from './billing-domain.error';

// The refusals of the tenant purge (M27, UC-147 / UC-148 / UC-141). They live beside, not inside,
// `billing-domain.error.ts`, which is at its file-length budget. Nothing throws them yet: the
// coordinator and the access decision do, from M27-S03 on; this story gives them their wire codes.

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

  constructor(message = 'The tenant cannot be purged or deactivated in its current state') {
    super(message);
    this.name = 'PurgeNotAllowedError';
  }
}

/** Ikaro's own tenant is never purged or deactivated. `403`. */
export class PurgeProtectedError extends BillingDomainError implements DomainErrorShape {
  readonly code = BillingErrorCode.PURGE_PROTECTED;

  constructor(message = 'This tenant is protected and can never be purged or deactivated') {
    super(message);
    this.name = 'PurgeProtectedError';
  }
}
