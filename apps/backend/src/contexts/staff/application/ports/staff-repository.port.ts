import { Staff, StaffRole } from '../../domain/staff.aggregate';

export const STAFF_REPOSITORY = Symbol('IStaffRepository');

export type StaffStatusFilter = 'ACTIVE' | 'DEACTIVATED' | 'ANY';

export interface StaffFilters {
  ids?: string[];
  roles?: StaffRole[];
  status?: StaffStatusFilter;
  search?: string;
  limit: number;
  offset: number;
}

export interface FindAllByTenantResult {
  items: Staff[];
  total: number;
}

export interface IStaffRepository {
  findByTenantAndOAuthId(tenantId: string, googleOAuthId: string): Promise<Staff | null>;
  findAllByGoogleOAuthId(googleOAuthId: string): Promise<Staff[]>;
  findByTenantAndEmail(tenantId: string, email: string): Promise<Staff | null>;
  // Row lock (`FOR UPDATE`) on the one staff row: for a use case that reads the row and then saves
  // the whole aggregate, so a concurrent writer cannot have its change overwritten by the stale
  // read (docs/LOCK_CATALOG.md R7). Throws outside a transaction: the lock would be silently void.
  findByTenantAndEmailForUpdate(tenantId: string, email: string): Promise<Staff | null>;
  findAllByEmail(email: string): Promise<Staff[]>;
  findById(id: string, tenantId: string): Promise<Staff | null>;
  findAllByTenant(tenantId: string, filters: StaffFilters): Promise<FindAllByTenantResult>;
  countActiveManagersByTenant(tenantId: string): Promise<number>;
  save(staff: Staff): Promise<void>;
}
