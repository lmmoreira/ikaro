export const TENANT_PURGE_FLAG = Symbol('TenantPurgeFlag');

/**
 * The rollout of the tenant purge (M27, decision 26). Both flags are fixed for the life of the
 * process (an env var changes with a deploy), so the provider reads them once. Nothing else reads
 * the env vars: a use case asks this.
 */
export interface TenantPurgeFlag {
  /** `FEATURE_FLAG_TENANT_PURGE`: gates the discard (UC-141), the operator delete (UC-147) and `canDiscard`. */
  isEnabled(): boolean;
  /**
   * `FEATURE_FLAG_AUTOMATIC_TENANT_PURGE`: the daily sweep may erase tenants. The discard also
   * needs it, so a manager can never suspend a tenant that nothing will erase.
   */
  isAutomaticEnabled(): boolean;
}
