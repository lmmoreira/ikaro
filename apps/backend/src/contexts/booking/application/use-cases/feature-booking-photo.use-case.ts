import { Inject, Injectable } from '@nestjs/common';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IStorageService, STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import { extractTenantIdFromPath } from '../../../../shared/utils/extract-tenant-id-from-path';
import {
  BookingNotFoundError,
  BookingPhotoNotOnBookingError,
  BookingPhotoNotUploadedError,
} from '../../domain/errors/booking-domain.error';
import { FeatureBookingPhotoDto } from '../dtos/feature-booking-photo.dto';
import { BOOKING_REPOSITORY, IBookingRepository } from '../ports/booking-repository.port';

export type FeatureBookingPhotoUseCaseInput = FeatureBookingPhotoDto & { tenantId: string };

export interface FeatureBookingPhotoUseCaseResult {
  filePath: string;
  url: string;
  photoType: 'before' | 'after';
}

@Injectable()
export class FeatureBookingPhotoUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookingRepository: IBookingRepository,
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
  ) {}

  async execute(input: FeatureBookingPhotoUseCaseInput): Promise<FeatureBookingPhotoUseCaseResult> {
    const { tenantId, bookingId, filePath: sourcePath } = input;

    if (extractTenantIdFromPath(sourcePath) !== tenantId) {
      throw new BookingPhotoNotUploadedError(sourcePath);
    }
    if (!(await this.storageService.exists(sourcePath))) {
      throw new BookingPhotoNotUploadedError(sourcePath);
    }

    const photoType = await this.resolvePhotoType(tenantId, bookingId, sourcePath);
    const fileName = sourcePath.split('/').pop()!;
    const filePath = `tenants/${tenantId}/hotsite/gallery/${uuidv7()}/${fileName}`;

    await this.storageService.copy(sourcePath, filePath);

    return { filePath, url: this.storageService.getPublicUrl(filePath), photoType };
  }

  private async resolvePhotoType(
    tenantId: string,
    bookingId: string,
    sourcePath: string,
  ): Promise<'before' | 'after'> {
    const booking = await this.bookingRepository.findById(bookingId, tenantId);
    if (!booking) throw new BookingNotFoundError(bookingId);

    const isBefore = booking.beforeServicePhotoUrls.includes(sourcePath);
    const isAfter = booking.afterServicePhotoUrls.includes(sourcePath);
    if (isBefore === isAfter) throw new BookingPhotoNotOnBookingError(sourcePath, bookingId);

    return isBefore ? 'before' : 'after';
  }
}
