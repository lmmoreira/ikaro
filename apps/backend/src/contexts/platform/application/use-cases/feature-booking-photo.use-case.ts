import { Inject, Injectable } from '@nestjs/common';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IStorageService, STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import {
  type ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import {
  type ITenantStorageOperationRepository,
  TENANT_STORAGE_OPERATION_REPOSITORY,
} from '../../../../shared/ports/tenant-storage-operation-repository.port';
import { beginTenantPromotions } from '../../../../shared/utils/tenant-image-promotion';
import { extractTenantIdFromPath } from '../../../../shared/utils/extract-tenant-id-from-path';
import { HotsiteImageNotUploadedError } from '../../domain/errors/platform-domain.error';
import { FeatureBookingPhotoDto } from '../dtos/feature-booking-photo.dto';

export type FeatureBookingPhotoUseCaseInput = FeatureBookingPhotoDto & { tenantId: string };

export interface FeatureBookingPhotoUseCaseResult {
  filePath: string;
  url: string;
  photoType: 'before' | 'after';
}

@Injectable()
export class FeatureBookingPhotoUseCase {
  constructor(
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    @Inject(TENANT_STORAGE_OPERATION_REPOSITORY)
    private readonly operations: ITenantStorageOperationRepository,
  ) {}

  async execute(dto: FeatureBookingPhotoUseCaseInput): Promise<FeatureBookingPhotoUseCaseResult> {
    const { tenantId } = dto;

    const sourceTenantId = extractTenantIdFromPath(dto.filePath);
    if (sourceTenantId !== tenantId) {
      throw new HotsiteImageNotUploadedError(dto.filePath);
    }

    // The generation read here is the one copied: an object replaced or erased since fails the copy.
    const state = await this.storageService.getObjectState(dto.filePath);
    if (!state || state.size === 0) throw new HotsiteImageNotUploadedError(dto.filePath);

    const fileName = dto.filePath.split('/').pop()!;
    const filePath = `tenants/${tenantId}/hotsite/gallery/${uuidv7()}/${fileName}`;

    // The copy writes tenant data into the public bucket, so it is recorded under the fence first (a
    // purging tenant is refused here) and settled once the copy has returned, whatever its result.
    await this.tx.run(tenantId, () =>
      beginTenantPromotions(this.operations, tenantId, [
        { from: dto.filePath, sourceGeneration: state.generation },
      ]),
    );
    try {
      await this.storageService.copy(dto.filePath, filePath, 'public', {
        sourceGeneration: state.generation,
      });
    } finally {
      await this.operations.settle(tenantId, dto.filePath);
    }

    return { filePath, url: this.storageService.getPublicUrl(filePath), photoType: dto.photoType };
  }
}
