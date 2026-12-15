import { Inject, Injectable } from '@nestjs/common';
import { uuidv7 } from '../../domain/uuid-v7';
import { AppLogger } from '../../observability/app-logger';
import {
  type GenerateWriteSignedUrlResult,
  type IStorageService,
  STORAGE_SERVICE,
} from '../../ports/storage.service.port';
import {
  TENANT_ADMITTED_TRANSACTION,
  type ITenantAdmittedTransaction,
} from '../../ports/tenant-admitted-transaction.port';
import {
  type ITenantStorageOperationRepository,
  TENANT_STORAGE_OPERATION_REPOSITORY,
} from '../../ports/tenant-storage-operation-repository.port';

// The signed URL lives 15 minutes (GcsSignedUrlAdapter); the reservation outlives it by a margin so
// a client that starts at the last second still finds its row when it promotes.
const RESERVATION_TTL_MS = 30 * 60 * 1000;

export interface IssueWriteUrlInput {
  tenantId: string;
  storagePath: string;
  contentType: string;
  bucket?: 'private' | 'public';
}

/**
 * The only way a tenant is handed a signed upload URL, and the only check before an upload is
 * promoted (M27-S03c, docs/LOCK_CATALOG.md P-W1). A signed PUT is a capability the tenant holds
 * after the transaction that issued it has committed, so the purge cannot rely on a fence alone:
 *
 * 1. reserve a unique path under the write fence (a purge that committed first refuses here);
 * 2. create an EMPTY placeholder object outside any transaction and read its generation;
 * 3. record that generation under the fence again, then sign a PUT bound to exactly that
 *    generation (`x-goog-if-generation-match`). Deleting the object, as the purge's STORAGE step
 *    does, makes every URL issued for it fail: storage cannot recreate it, and generation zero
 *    ("create if absent") is never used.
 *
 * A promotion reads the object's state, rejects the empty placeholder and pins its copy to the
 * generation it read (`prepareTenantImagePromotion`, `PhotoExistenceService`). The reservation row
 * is not settled on promotion: it expires on its own and is deleted by the tenant's next
 * reservation; `countOutstanding` reports the live ones.
 */
@Injectable()
export class TenantUploadService {
  private readonly logger = new AppLogger(TenantUploadService.name);

  constructor(
    @Inject(STORAGE_SERVICE) private readonly storage: IStorageService,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    @Inject(TENANT_STORAGE_OPERATION_REPOSITORY)
    private readonly operations: ITenantStorageOperationRepository,
  ) {}

  async issueWriteUrl(input: IssueWriteUrlInput): Promise<GenerateWriteSignedUrlResult> {
    const { tenantId, storagePath, contentType } = input;
    const bucket = input.bucket ?? 'private';
    const operationId = uuidv7();
    // Wall-clock time on purpose: the signed URL's own expiry is wall-clock, not the dev clock.
    const now = new Date();

    // 1. Reserve under the fence. Expired reservations of this tenant are cleaned here: an
    // abandoned one (a client that never uploaded, a crash after the placeholder) must not
    // outlive its URL; the object itself expires with the bucket's tmp/ lifecycle rule.
    await this.tx.run(tenantId, async () => {
      await this.operations.deleteExpired(tenantId, now);
      await this.operations.insertReserved({
        tenantId,
        id: operationId,
        storagePath,
        bucket,
        expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS),
      });
    });

    // 2. External work, outside every transaction and lock.
    const placeholder = await this.storage.createPlaceholder(storagePath, bucket);

    // 3. Record the generation under the fence, then sign. A purge admitted between 1 and here is
    // refused by this transaction, and the placeholder it may have outlived is removed.
    try {
      await this.tx.run(tenantId, async () => {
        const recorded = await this.operations.markReady(
          tenantId,
          operationId,
          placeholder.generation,
        );
        if (!recorded) throw new Error(`Upload reservation ${operationId} is no longer pending`);
      });
    } catch (error) {
      await this.storage.delete(storagePath, bucket).catch((cleanupError: unknown) => {
        this.logger.warn('Could not remove an upload placeholder after a refused reservation', {
          tenantId,
          error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
        });
      });
      throw error;
    }

    return this.storage.generateWriteSignedUrl(storagePath, contentType, bucket, {
      ifGenerationMatch: placeholder.generation,
    });
  }
}
