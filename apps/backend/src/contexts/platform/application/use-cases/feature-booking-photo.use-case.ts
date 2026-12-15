import { Inject, Injectable } from '@nestjs/common';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IStorageService, STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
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
  constructor(@Inject(STORAGE_SERVICE) private readonly storageService: IStorageService) {}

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

    await this.storageService.copy(dto.filePath, filePath, 'public', {
      sourceGeneration: state.generation,
    });

    return { filePath, url: this.storageService.getPublicUrl(filePath), photoType: dto.photoType };
  }
}
