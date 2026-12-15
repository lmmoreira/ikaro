import { TenantUploadService } from '../../shared/application/services/tenant-upload.service';
import { InMemoryStorageService } from '../infrastructure/in-memory-storage.service';
import { InMemoryTenantAdmittedTransaction } from '../infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryTenantStorageOperationRepository } from '../repositories/shared/in-memory-tenant-storage-operation.repository';

// The real TenantUploadService over the in-memory twins: a spec proves the reserve / placeholder /
// bind order and the refusal, not a pass-through. `admitted.access.seedPurging(tenantId)` makes the
// next reservation refuse, like a purge that committed first.
export function makeTenantUploadService(
  storage: InMemoryStorageService = new InMemoryStorageService(),
) {
  const admitted = new InMemoryTenantAdmittedTransaction();
  const operations = new InMemoryTenantStorageOperationRepository();
  const service = new TenantUploadService(storage, admitted, operations);
  return { service, storage, admitted, operations };
}
