import type {
  TenantPurgeDispatchDecision,
  TenantPurgeDispatchRequest,
} from '../purge/tenant-purge-work.types';

export const TENANT_PURGE_DISPATCH_VALIDATOR = Symbol('ITenantPurgeDispatchValidator');

/**
 * Admission of a participant delivery: is this tenant's job real, active and in the phase the
 * participant belongs to? Implemented by Billing (it owns the job), so no other context reads a
 * Billing table. Fail closed: anything but `{ admitted: true }` means no destructive work.
 * M27-S13b extends the Billing adapter with the independent authorization evidence.
 */
export interface ITenantPurgeDispatchValidator {
  validate(request: TenantPurgeDispatchRequest): Promise<TenantPurgeDispatchDecision>;
}
