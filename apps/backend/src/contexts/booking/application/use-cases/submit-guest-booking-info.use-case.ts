import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import {
  BookingForbiddenError,
  BookingNotFoundError,
} from '../../domain/errors/booking-domain.error';
import { IBookingRepository, BOOKING_REPOSITORY } from '../ports/booking-repository.port';
import {
  IResourceOccupancyRepository,
  RESOURCE_OCCUPANCY_REPOSITORY,
} from '../ports/resource-occupancy-repository.port';
import { IServiceRepository, SERVICE_REPOSITORY } from '../ports/service-repository.port';
import { restartBookingHold } from './restart-booking-hold.helpers';
import { PhotoExistenceService } from '../services/photo-existence.service';
import { SubmitGuestBookingInfoDto } from '../dtos/submit-guest-booking-info.dto';

export type SubmitGuestBookingInfoUseCaseInput = SubmitGuestBookingInfoDto & {
  tenantId: string;
  correlationId: string;
};

export interface SubmitGuestBookingInfoUseCaseResult {
  bookingId: string;
  status: string;
  infoSubmittedAt: string;
}

@Injectable()
export class SubmitGuestBookingInfoUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookingRepo: IBookingRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    private readonly photoExistenceService: PhotoExistenceService,
    @Inject(SERVICE_REPOSITORY) private readonly serviceRepo: IServiceRepository,
    @Inject(RESOURCE_OCCUPANCY_REPOSITORY)
    private readonly occupancyRepo: IResourceOccupancyRepository,
  ) {}

  async execute(
    input: SubmitGuestBookingInfoUseCaseInput,
  ): Promise<SubmitGuestBookingInfoUseCaseResult> {
    const { tenantId, correlationId } = input;

    const booking = await this.bookingRepo.findById(input.bookingId, tenantId);
    if (!booking) throw new BookingNotFoundError(input.bookingId);

    if (booking.customerId !== null) throw new BookingForbiddenError();

    const { permanentPaths: photoUrls, operations } =
      await this.photoExistenceService.preparePhotoPromotion(
        input.photoUrls ?? [],
        tenantId,
        input.bookingId,
      );

    booking.submitInformation(
      input.contactEmail,
      { notes: input.response },
      correlationId,
      { type: 'GUEST', id: null },
      photoUrls,
    );

    await this.tx.run(input.tenantId, async () => {
      await this.bookingRepo.save(booking);
      await restartBookingHold(
        { serviceRepo: this.serviceRepo, occupancyRepo: this.occupancyRepo },
        booking,
      );
      await this.photoExistenceService.beginPhotoPromotion(input.tenantId, operations);
      await this.tx.scheduleAfterCommit(() =>
        this.photoExistenceService.executePhotoPromotion(operations),
      );
    });

    return {
      bookingId: booking.id,
      status: booking.status,
      infoSubmittedAt: booking.infoSubmittedAt!.toISOString(),
    };
  }
}
