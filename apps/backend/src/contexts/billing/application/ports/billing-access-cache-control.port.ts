export const BILLING_ACCESS_CACHE_CONTROL = Symbol('IBillingAccessCacheControl');

/**
 * Evicts one tenant's cached subscription (the answer behind the tenant-access read, up to 300 s
 * for an operational one). Bound only in `local` and `staging` (`DevBillingModule.register`):
 * nothing in production can resolve this token, so the dev eviction use case cannot exist there.
 * It exists for tooling that edits the subscription rows with SQL, which `save()` never sees.
 */
export interface IBillingAccessCacheControl {
  evict(tenantId: string): Promise<void>;
}
