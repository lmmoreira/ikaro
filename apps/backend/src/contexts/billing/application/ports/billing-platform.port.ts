export const BILLING_PLATFORM_PORT = Symbol('IBillingPlatformPort');

/** The only Platform facts Billing's access resolver reads about a tenant (M25-S13). */
export interface BillingTenantInfo {
  tenantId: string;
  slug: string;
  countryCode: string;
  timezone: string;
  createdAt: Date;
}

/** A tenant's name and slug: all the operator's account list reads of Platform besides the id (M26-S42). */
export interface BillingTenantIdentity {
  tenantId: string;
  name: string;
  slug: string;
  /** Ikaro's own tenant: `PlatformOwnerPolicy` applied to the slug, read with the identity so a page of rows needs no read per row. */
  isPlatformOwner: boolean;
}

/** The keyset position of the last tenant of a page: the next page starts after it. */
export interface BillingTenantCursor {
  createdAt: Date;
  id: string;
}

/**
 * Read-only tenant info for Billing. An unknown tenant is a typed
 * `BillingTenantNotFoundError`, never a transient error: the access resolver must not fail open
 * for an id that does not exist.
 */
export interface IBillingPlatformPort {
  getTenantInfo(tenantId: string): Promise<BillingTenantInfo>;

  /**
   * One keyset page of the tenants created strictly before `cutoff`, oldest first (`created_at`,
   * then `id`), active and inactive alike, starting after `after` when given. The self-heal job
   * (UC-140) walks it and diffs each page against Billing's own subscriptions.
   */
  listTenantsCreatedBefore(
    cutoff: Date,
    limit: number,
    after?: BillingTenantCursor,
  ): Promise<BillingTenantInfo[]>;

  /**
   * The name and slug of the given tenants in ONE read (the operator's account page, at most 100
   * ids). An unknown id is simply absent from the answer, never an error: a list must not fail
   * because one tenant row is gone. An empty `tenantIds` answers `[]` without reading.
   */
  getTenantIdentities(tenantIds: readonly string[]): Promise<BillingTenantIdentity[]>;

  /**
   * Whether the tenant is Ikaro's own (the platform-owner tenant, UC-131): Platform's
   * `PlatformOwnerPolicy` applied to the tenant's slug. An unknown tenant is not the owner, never
   * an error: the one question the owner guard and the nav read ask, so neither re-implements it.
   */
  isPlatformOwner(tenantId: string): Promise<boolean>;
}
