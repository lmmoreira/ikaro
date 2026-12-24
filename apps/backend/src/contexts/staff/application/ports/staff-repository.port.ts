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
  findAllByEmail(email: string): Promise<Staff[]>;
  findById(id: string, tenantId: string): Promise<Staff | null>;
  findAllByTenant(tenantId: string, filters: StaffFilters): Promise<FindAllByTenantResult>;
  countActiveManagersByTenant(tenantId: string): Promise<number>;
  save(staff: Staff): Promise<void>;
  /**
   * Writes the Google link (`google_oauth_id`, `name`, `updated_at`) of an existing row and nothing
   * else, as one `UPDATE … WHERE id AND tenant_id`. It never inserts: `save()` re-creates a row that
   * was deleted after the caller read it, which a tenant purge's STAFF step must never see happen
   * (UC-132, M27-S08). Returns `false` when no row matched.
   */
  linkGoogleAccount(staff: Staff): Promise<boolean>;
}
