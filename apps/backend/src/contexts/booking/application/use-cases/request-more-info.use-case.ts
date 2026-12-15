import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { BookingNotFoundError } from '../../domain/errors/booking-domain.error';
import { IBookingRepository, BOOKING_REPOSITORY } from '../ports/booking-repository.port';
import { RequestMoreInfoDto } from '../dtos/request-more-info.dto';

export type RequestMoreInfoUseCaseInput = RequestMoreInfoDto & {
  tenantId: string;
  staffId: string;
  actorRole: 'STAFF' | 'MANAGER';
  correlationId: string;
};

export interface RequestMoreInfoUseCaseResult {
  bookingId: string;
  status: string;
  infoRequestedAt: string;
}

@Injectable()
export class RequestMoreInfoUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookingRepo: IBookingRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(input: RequestMoreInfoUseCaseInput): Promise<RequestMoreInfoUseCaseResult> {
    const { tenantId, staffId, correlationId } = input;

    const booking = await this.bookingRepo.findById(input.bookingId, tenantId);
    if (!booking) throw new BookingNotFoundError(input.bookingId);

    booking.requestMoreInfo({ type: input.actorRole, id: staffId }, input.message, correlationId);

    await this.tx.run(input.tenantId, async () => {
      await this.bookingRepo.save(booking);
    });

    return {
      bookingId: booking.id,
      status: booking.status,
      infoRequestedAt: booking.infoRequestedAt!.toISOString(),
    };
  }
}
