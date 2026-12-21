import type { BillingSuspensionReason } from '@ikaro/types/protocol/billing-suspension';
import type { FeatureKey } from '@ikaro/validation';

export const TENANT_ACCESS_PORT = Symbol('TenantAccessPort');

export type TenantAccessStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED';
export type TenantAccessSuspensionReason = BillingSuspensionReason;
export type TenantAccessTier = 'STANDARD' | 'BASIC' | 'PLUS';

export interface TenantAccessFeature {
  key: FeatureKey;
  tier: TenantAccessTier;
}

/**
 * What the rest of the system learns about a tenant (docs/DOMAIN_MODEL.md § Entry point:
 * `TenantAccessPort`). `operational` is `status !== 'SUSPENDED'`; a feature is entitled when the
 * tenant is operational and the feature is in `features`.
 *
 * `provisional`, `degraded` and `purging` are internal-only markers (M25-S13 discovery, M27-S03): no
 * role-reduced view ever carries them. `provisional`: a tenant inside the provisioning window, no
 * subscription yet. `degraded`: the fail-open answer after a lookup error (never cached).
 * `purging`: a purge was requested for the tenant (`purge_requested_at`), the answer is the denied
 * `SUSPENDED` shape, and `TenantAccessGuard` refuses it under every suspension policy.
 */
export interface TenantAccess {
  status: TenantAccessStatus;
  suspensionReason: TenantAccessSuspensionReason | null;
  operational: boolean;
  features: TenantAccessFeature[];
  /**
   * The first tenant-local day (`YYYY-MM-DD`) the BOOKING feature no longer applies, from a saved
   * removal of a running item or a trial selection without BOOKING; `null` or absent when none is
   * pending. Internal-only (M26-S18b): no role-reduced view carries it. This cached copy drives
   * the display clamps; the write paths read the authoritative `getBookableUntil`.
   */
  bookableUntil?: string | null;
  provisional?: true;
  degraded?: true;
  purging?: true;
}

/**
 * The one synchronous contract for "is this tenant operational, and is feature X entitled?".
 * Takes an explicit `tenantId` (never `RequestContext`: a cron has none). Billing implements it
 * behind a cache; every context injects `TENANT_ACCESS_PORT` without importing Billing.
 */
export interface TenantAccessPort {
  getAccess(tenantId: string): Promise<TenantAccess>;

  /**
   * The BOOKING cap read at write time (M26-S18b): bypasses every cache, so a second instance
   * holding a stale `getAccess` answer still refuses a commitment beyond the effective date. `null`
   * when no removal is pending. A failed read propagates (it never fails open).
   */
  getBookableUntil(tenantId: string): Promise<string | null>;

  /**
   * Ids of tenants whose subscription is `SUSPENDED` **or has a purge requested** (M27-S03, any
   * status, an exempt one included), for the rare cross-tenant scan (never one `getAccess` per
   * tenant). A tenant with no subscription row at all is not in this list even when
   * `getAccess` denies it after the provisioning window: Billing reads only its own tables here,
   * and the M26 self-heal job repairs that incident.
   */
  listSuspendedTenantIds(): Promise<string[]>;

  /**
   * Ids of operational tenants that lack one feature, plus every tenant with a purge requested
   * whatever its status or entitlement (M27-S03); ids only: never another tenant's state.
   */
  findTenantIdsNotEntitledTo(feature: FeatureKey): Promise<string[]>;

  /**
   * Ids of tenants with a purge requested, any status (M27-S21): only the purge-marked ones, never
   * the plain `SUSPENDED` set, because a cron that keeps running for a suspended tenant (loyalty
   * expiry, O-L1) must still skip a tenant whose data is being erased. One indexed read per run,
   * ids only; a failed read propagates (the caller fails the run, it never assumes "none").
   */
  listPurgingTenantIds(): Promise<string[]>;
}
