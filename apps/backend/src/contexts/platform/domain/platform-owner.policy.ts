/** Injection token for the `PlatformOwnerPolicy` built once with the platform owner's slug. */
export const PLATFORM_OWNER_POLICY = Symbol('PlatformOwnerPolicy');

/**
 * Whether a tenant is the platform-owner tenant, the one whose slug equals
 * `PLATFORM_OWNER_TENANT_SLUG` (UC-131). Pure domain: the owner slug is given at construction
 * (null when the variable is unset, which makes nobody the owner). The one place that comparison
 * lives, shared by the hotsite read, update and template-apply use cases.
 */
export class PlatformOwnerPolicy {
  constructor(private readonly ownerSlug: string | null) {}

  isOwner(tenantSlug: string): boolean {
    return this.ownerSlug !== null && tenantSlug === this.ownerSlug;
  }
}
