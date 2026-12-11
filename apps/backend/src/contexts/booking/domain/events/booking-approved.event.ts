import { DomainEvent } from '../../../../shared/domain/domain-event';

interface BookingApprovedData extends Record<string, unknown> {
  bookingId: string;
  customerId: string | null;
  contactEmail: string;
  contactName: string;
  approvedSlot: { startTime: string; endTime: string };
  totalPrice: { amount: string; currency: string };
  lineSummary: {
    serviceId: string;
    serviceNameAtBooking: string;
    priceAtBooking: { amount: string; currency: string };
  }[];
  // null when the booking was born APPROVED by the tenant's AUTO_CONFIRM policy (TD65): no human
  // approver. No subscriber reads this field; the bus routes by event name only.
  approvedBy: string | null;
}

export class BookingApproved extends DomainEvent<BookingApprovedData> {
  readonly eventVersion = 1;
  readonly data: BookingApprovedData;

  constructor(tenantId: string, correlationId: string, data: BookingApprovedData) {
    super(tenantId, correlationId);
    this.data = data;
  }
}
