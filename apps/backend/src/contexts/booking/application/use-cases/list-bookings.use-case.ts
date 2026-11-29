import { Inject, Injectable } from '@nestjs/common';
import {
  BOOKING_REPOSITORY,
  BookingResourceAssignmentSummary,
  IBookingRepository,
} from '../ports/booking-repository.port';
import {
  FUTURE_COMMITMENT_EXCEPTION_REPOSITORY,
  IFutureCommitmentExceptionRepository,
} from '../ports/future-commitment-exception-repository.port';
import { IServiceRepository, SERVICE_REPOSITORY } from '../ports/service-repository.port';
import {
  loadCancellationWindowOverrides,
  resolveEffectiveCancellationWindowHours,
} from './booking-cancellation-window.helpers';
import { ListBookingsDto } from '../dtos/list-bookings.dto';
import { Booking } from '../../domain/booking.aggregate';
import { localDateEndUTC, localDateStartUTC } from '../../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';

export type ListBookingsUseCaseInput = ListBookingsDto & {
  tenantId: string;
  customerId?: string;
  tenantCancellationWindowHours: number;
  timezone: string;
};

function toInstantBound(
  value: string | undefined,
  timezone: string,
  localDateBound: (date: string, timezone: string) => Date,
): Date | undefined {
  if (!value) return undefined;
  return CalendarDate.isValid(value) ? localDateBound(value, timezone) : new Date(value);
}

export interface BookingLineSummary {
  lineId: string;
  serviceId: string;
  serviceNameAtBooking: string;
  durationMinsAtBooking: number;
  priceAtBooking: { amount: number; currency: string };
}

export interface BookingListItem {
  id: string;
  status: string;
  type: string;
  customerId: string | null;
  contactName: string;
  contactEmail: string;
  scheduledAt: string;
  totalDurationMins: number;
  totalPrice: { amount: number; currency: string };
  lineSummary: BookingLineSummary[];
  createdAt: string;
  // Deadline for customer self-cancellation (UC-007) — scheduledAt minus the booking's effective
  // cancellation window (the largest of its services' override-or-tenant windows). Only APPROVED bookings carry it; other statuses are null.
  cancellableUntil: string | null;
  // Which physical resource(s), if any, this booking's line(s) resolved to (M21/M22
  // resource-scoped scheduling) — display-only, always shown regardless of any client-side
  // filter state (TD44-S2 round 3). Empty for a booking with no resource requirements.
  assignedResources: readonly BookingResourceAssignmentSummary[];
  // M23-S46 — the booking has an open "Reservas a resolver" entry: a view of current data, never
  // stored. Always false for a customer-scoped list (staff-only information, never looked up).
  hasOpenException: boolean;
}

export interface ListBookingsUseCaseResult {
  items: BookingListItem[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

@Injectable()
export class ListBookingsUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookingRepo: IBookingRepository,
    @Inject(FUTURE_COMMITMENT_EXCEPTION_REPOSITORY)
    private readonly exceptionRepo: IFutureCommitmentExceptionRepository,
    @Inject(SERVICE_REPOSITORY) private readonly serviceRepo: IServiceRepository,
  ) {}

  async execute(input: ListBookingsUseCaseInput): Promise<ListBookingsUseCaseResult> {
    const { tenantId, customerId, tenantCancellationWindowHours } = input;

    const { items, total, resourceAssignmentsByBookingId } = await this.findPage(input);

    // One lookup for the whole page (an empty page makes none). A customer's own list never carries
    // the marker, so it is not queried at all.
    const openExceptionIds: ReadonlySet<string> =
      customerId === undefined && items.length > 0
        ? await this.exceptionRepo.findOpenAffectedBookingIds(
            tenantId,
            items.map((b) => b.id),
          )
        : new Set();

    // One narrow lookup for the whole page, for the APPROVED rows only (the only ones with a window).
    const windowOverrides = await loadCancellationWindowOverrides(
      this.serviceRepo,
      tenantId,
      items,
    );

    return {
      items: items.map((b) =>
        this.toListItem(
          b,
          resolveEffectiveCancellationWindowHours(
            b,
            windowOverrides,
            tenantCancellationWindowHours,
          ),
          resourceAssignmentsByBookingId.get(b.id) ?? [],
          openExceptionIds.has(b.id),
        ),
      ),
      pagination: {
        limit: input.limit,
        offset: input.offset,
        total,
        hasMore: input.offset + input.limit < total,
      },
    };
  }

  private findPage(input: ListBookingsUseCaseInput) {
    return this.bookingRepo.findAllByTenantPaginated(input.tenantId, {
      status: input.status,
      customerId: input.customerId,
      recurringScheduleId: input.recurringScheduleId,
      scheduledAfter: toInstantBound(input.from, input.timezone, localDateStartUTC),
      scheduledBefore: toInstantBound(input.to, input.timezone, localDateEndUTC),
      limit: input.limit,
      offset: input.offset,
    });
  }

  private toListItem(
    booking: Booking,
    effectiveCancellationWindowHours: number,
    assignedResources: readonly BookingResourceAssignmentSummary[],
    hasOpenException: boolean,
  ): BookingListItem {
    return {
      id: booking.id,
      status: booking.status,
      type: booking.type,
      customerId: booking.customerId,
      contactName: booking.contactName,
      contactEmail: booking.contactEmail.address,
      scheduledAt: booking.scheduledAt.toISOString(),
      totalDurationMins: booking.totalDurationMins,
      totalPrice: {
        amount: booking.totalPrice.amount.toNumber(),
        currency: booking.totalPrice.currency,
      },
      lineSummary: booking.lines.map((l) => ({
        lineId: l.lineId,
        serviceId: l.serviceId,
        serviceNameAtBooking: l.serviceNameAtBooking,
        durationMinsAtBooking: l.durationMinsAtBooking,
        priceAtBooking: {
          amount: l.priceAtBooking.amount.toNumber(),
          currency: l.priceAtBooking.currency,
        },
      })),
      createdAt: booking.createdAt.toISOString(),
      cancellableUntil: booking.cancellableUntilIso(effectiveCancellationWindowHours),
      assignedResources,
      hasOpenException,
    };
  }
}
