import { InvalidStoragePrefixError } from '../../../shared/domain/invalid-storage-prefix.error';
import { isUuidV7 } from '../../../shared/domain/uuid-v7';

export type StorageBucketName = 'private' | 'public';

export interface TenantStoragePrefix {
  bucket: StorageBucketName;
  prefix: string;
  /** The key its removals are counted under in the purge step's `counts` (numbers only, no PII). */
  countKey: string;
}

/**
 * Every place a tenant's stored objects live (UC-132 step 3, M27-S05): the permanent folder in
 * both buckets and the bucket-root upload staging folder, which exists in the private bucket only
 * (`copy()` always reads `tmp/` from there). The one place these strings are built; a new folder
 * is one more entry here. A `tenantId` that is not a UUID would build `tenants//`, so it throws
 * `InvalidStoragePrefixError`.
 */
export function tenantStoragePrefixes(tenantId: string): readonly TenantStoragePrefix[] {
  if (!isUuidV7(tenantId)) throw new InvalidStoragePrefixError(`tenants/${tenantId}/`);
  // Object names are case-sensitive and `uuidv7()` writes them lowercase, while an operator route
  // can hand over an uppercase id: build the prefixes from the lowercase form.
  const id = tenantId.toLowerCase();
  return [
    { bucket: 'private', prefix: `tenants/${id}/`, countKey: 'gcs_private_tenants' },
    { bucket: 'public', prefix: `tenants/${id}/`, countKey: 'gcs_public_tenants' },
    { bucket: 'private', prefix: `tmp/${id}/`, countKey: 'gcs_private_tmp' },
  ];
}
