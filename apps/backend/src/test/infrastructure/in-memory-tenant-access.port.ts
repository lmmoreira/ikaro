import type { FeatureKey } from '@ikaro/validation';
import type { TenantAccess, TenantAccessPort } from '../../shared/ports/tenant-access.port';

const ALL_FEATURES: TenantAccess['features'] = [
  { key: 'HOTSITE', tier: 'STANDARD' },
  { key: 'BOOKING', tier: 'STANDARD' },
  { key: 'LOYALTY', tier: 'STANDARD' },
  { key: 'CHATBOT', tier: 'BASIC' },
  { key: 'LEAD_FORM', tier: 'STANDARD' },
];

// The `TenantAccessPort` double the other contexts' specs use. A tenant nobody seeded is
// operational with every feature, so a spec only seeds the case it is about (a suspended tenant,
// a tenant without one feature).
export class InMemoryTenantAccessPort implements TenantAccessPort {
  private readonly byTenant = new Map<string, TenantAccess>();
  private readonly suspendedIds: string[] = [];
  private readonly purgingIds: string[] = [];
  private readonly notEntitledIds = new Map<FeatureKey, string[]>();
  // State-based replacement for a jest.fn() call-count assertion.
  readonly getAccessCalls: string[] = [];
  readonly getBookableUntilCalls: string[] = [];
  listSuspendedCalls = 0;
  listPurgingCalls = 0;
  readonly notEntitledCalls: FeatureKey[] = [];
  // Set to make both batch reads throw, like a Billing read that fails.
  batchReadError: Error | null = null;
  // Set to make getAccess() throw, like a lookup that fails (the gate fails open on it).
  getAccessError: Error | null = null;

  seed(tenantId: string, access: TenantAccess): void {
    this.byTenant.set(tenantId, access);
  }

  seedSuspended(tenantId: string): void {
    this.byTenant.set(tenantId, {
      status: 'SUSPENDED',
      suspensionReason: 'NON_PAYMENT',
      operational: false,
      features: [],
    });
    this.suspendedIds.push(tenantId);
  }

  // A tenant with a purge requested (M27-S03): the real answer is the denied SUSPENDED shape with
  // the internal `purging` marker, and the tenant is on the suspended list, whatever its status.
  seedPurging(tenantId: string): void {
    this.byTenant.set(tenantId, {
      status: 'SUSPENDED',
      suspensionReason: null,
      operational: false,
      features: [],
      purging: true,
    });
    this.suspendedIds.push(tenantId);
    this.purgingIds.push(tenantId);
  }

  // A suspended tenant coming back: operational again, with every feature (the default).
  reactivate(tenantId: string): void {
    this.byTenant.delete(tenantId);
    const index = this.suspendedIds.indexOf(tenantId);
    if (index >= 0) this.suspendedIds.splice(index, 1);
    const purgingIndex = this.purgingIds.indexOf(tenantId);
    if (purgingIndex >= 0) this.purgingIds.splice(purgingIndex, 1);
  }

  seedNotEntitledTo(feature: FeatureKey, tenantIds: string[]): void {
    this.notEntitledIds.set(feature, tenantIds);
  }

  async getAccess(tenantId: string): Promise<TenantAccess> {
    this.getAccessCalls.push(tenantId);
    if (this.getAccessError) throw this.getAccessError;
    return (
      this.byTenant.get(tenantId) ?? {
        status: 'ACTIVE',
        suspensionReason: null,
        operational: true,
        features: [...ALL_FEATURES],
      }
    );
  }

  // The authoritative write-time read: whatever the seeded answer says, never an error from
  // `getAccessError` (that models the cached read only).
  async getBookableUntil(tenantId: string): Promise<string | null> {
    this.getBookableUntilCalls.push(tenantId);
    return this.byTenant.get(tenantId)?.bookableUntil ?? null;
  }

  async listSuspendedTenantIds(): Promise<string[]> {
    this.listSuspendedCalls += 1;
    if (this.batchReadError) throw this.batchReadError;
    return [...this.suspendedIds];
  }

  async listPurgingTenantIds(): Promise<string[]> {
    this.listPurgingCalls += 1;
    if (this.batchReadError) throw this.batchReadError;
    return [...this.purgingIds];
  }

  async findTenantIdsNotEntitledTo(feature: FeatureKey): Promise<string[]> {
    this.notEntitledCalls.push(feature);
    if (this.batchReadError) throw this.batchReadError;
    return [...(this.notEntitledIds.get(feature) ?? [])];
  }
}
