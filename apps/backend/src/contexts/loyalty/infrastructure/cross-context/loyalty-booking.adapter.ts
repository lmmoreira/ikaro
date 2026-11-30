import { Injectable } from '@nestjs/common';
import { GetBookingByIdUseCase } from '../../../booking/application/use-cases/get-booking-by-id.use-case';
import { GetServicesUseCase } from '../../../booking/application/use-cases/get-services.use-case';
import { BookingNotFoundError } from '../../../booking/domain/errors/booking-domain.error';
import { ILoyaltyBookingPort, ServiceSummary } from '../../application/ports/loyalty-booking.port';

@Injectable()
export class LoyaltyBookingAdapter implements ILoyaltyBookingPort {
  constructor(
    private readonly getServices: GetServicesUseCase,
    private readonly getBookingById: GetBookingByIdUseCase,
  ) {}

  async findServicesByIds(tenantId: string, serviceIds: string[]): Promise<ServiceSummary[]> {
    if (serviceIds.length === 0) return [];
    const result = await this.getServices.execute({ tenantId, ids: serviceIds });
    return result.items.map((service) => ({ serviceId: service.id, serviceName: service.name }));
  }

  async findBookingServices(tenantId: string, bookingId: string): Promise<ServiceSummary[]> {
    try {
      // The tenant cancellation window only feeds the response's cancellableUntil field, which this
      // adapter never reads (it maps line service names only) — 0 is a safe unused placeholder. For
      // an APPROVED booking the use case still reads the booking's services once to resolve it.
      const booking = await this.getBookingById.execute({
        bookingId,
        tenantId,
        tenantCancellationWindowHours: 0,
      });
      return booking.lines.map((line) => ({
        serviceId: line.serviceId,
        serviceName: line.serviceNameAtBooking,
      }));
    } catch (err) {
      // Only a genuine "no such booking" collapses to an empty list; any other failure must propagate.
      if (err instanceof BookingNotFoundError) return [];
      throw err;
    }
  }
}
