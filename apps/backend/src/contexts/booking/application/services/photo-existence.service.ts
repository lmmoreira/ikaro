import { Inject, Injectable } from '@nestjs/common';
import { IStorageService, STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import {
  type ITenantStorageOperationRepository,
  TENANT_STORAGE_OPERATION_REPOSITORY,
} from '../../../../shared/ports/tenant-storage-operation-repository.port';
import { beginTenantPromotions } from '../../../../shared/utils/tenant-image-promotion';
import { extractTenantIdFromTmpPath } from '../../../../shared/utils/extract-tenant-id-from-tmp-path';
import { BookingPhotoNotUploadedError } from '../../domain/errors/booking-domain.error';
import { AppLogger } from '../../../../shared/observability/app-logger';

export interface PhotoPromotionOperation {
  tenantId: string;
  from: string;
  to: string;
  /** The generation the upload had when it was validated: the copy fails if it changed since. */
  sourceGeneration: string;
}

export interface PreparedPhotoPromotion {
  permanentPaths: string[];
  operations: PhotoPromotionOperation[];
}

@Injectable()
export class PhotoExistenceService {
  private readonly logger = new AppLogger(PhotoExistenceService.name);

  constructor(
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
    @Inject(TENANT_STORAGE_OPERATION_REPOSITORY)
    private readonly operations: ITenantStorageOperationRepository,
  ) {}

  /**
   * Pure validation + path computation — call before the aggregate is constructed/saved. No
   * storage mutation happens here; the actual copy/delete is deferred to `executePhotoPromotion`,
   * called via `scheduleAfterCommit()` only once the booking row is safely persisted.
   */
  async preparePhotoPromotion(
    tmpPaths: string[],
    tenantId: string,
    bookingId: string,
  ): Promise<PreparedPhotoPromotion> {
    const permanentPaths: string[] = [];
    const operations: PhotoPromotionOperation[] = [];
    for (const path of tmpPaths) {
      if (extractTenantIdFromTmpPath(path) !== tenantId) {
        throw new BookingPhotoNotUploadedError(path);
      }
      // An object that is absent, or still the empty placeholder an upload reservation created
      // (M27-S03c), was never uploaded.
      const state = await this.storageService.getObjectState(path, 'private');
      if (!state || state.size === 0) throw new BookingPhotoNotUploadedError(path);

      // Keep the tmp/ upload's uuid segment in the permanent path (tmp/<tenantId>/<uploadId>/
      // <fileName> -> tenants/<tenantId>/bookings/<bookingId>/<uploadId>/<fileName>) instead of
      // flattening to <fileName> alone — two uploads sharing an original filename (common with
      // phone-camera defaults like IMG_0001.jpg) would otherwise silently overwrite one another.
      const segments = path.split('/');
      const fileName = segments.pop()!;
      const uploadId = segments.pop()!;
      const permanentPath = `tenants/${tenantId}/bookings/${bookingId}/${uploadId}/${fileName}`;
      operations.push({
        tenantId,
        from: path,
        to: permanentPath,
        sourceGeneration: state.generation,
      });
      permanentPaths.push(permanentPath);
    }
    return { permanentPaths, operations };
  }

  /** Call inside the admitted transaction that saves the booking, before scheduling the copy. */
  beginPhotoPromotion(tenantId: string, operations: PhotoPromotionOperation[]): Promise<void> {
    return beginTenantPromotions(this.operations, tenantId, operations);
  }

  /**
   * Actual copy+delete — call via scheduleAfterCommit(), only after the booking row is saved.
   * Best-effort per file; each file's pending record is settled once its copy has returned.
   */
  async executePhotoPromotion(operations: PhotoPromotionOperation[]): Promise<void> {
    for (const { tenantId, from, to, sourceGeneration } of operations) {
      try {
        await this.storageService.copy(from, to, 'private', { sourceGeneration });
        await this.storageService.delete(from, 'private');
      } catch (err) {
        // Best-effort — the aggregate's photo fields already point at `to`; a failed copy just
        // means that path 404s until manually reconciled, not a broken booking record. Logged so
        // production failures are discoverable instead of silent.
        this.logger.error(
          `Failed to promote booking photo from ${from} to ${to}: ${(err as Error).message}`,
          (err as Error).stack,
        );
      }
      await this.settle(tenantId, from);
    }
  }

  private async settle(tenantId: string, from: string): Promise<void> {
    try {
      await this.operations.settle(tenantId, from);
    } catch (err) {
      // The record stays outstanding, which is the safe direction: the purge resolves it.
      this.logger.error(
        `Failed to settle the promotion record of ${from}: ${(err as Error).message}`,
        (err as Error).stack,
      );
    }
  }
}
