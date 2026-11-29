import { InMemoryFutureCommitmentExceptionRepository } from '../../../../test/repositories/booking/in-memory-future-commitment-exception.repository';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryBookingStatusTransitionRepository } from '../../../../test/repositories/booking/in-memory-booking-status-transition.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { ServiceBuilder } from '../../../../test/builders/booking/service.builder';
import {
  BookingBuilder,
  BookingLineBuilder,
  FutureCommitmentExceptionBuilder,
} from '../../../../test/builders/booking/index';
import { futureDate } from '../../../../test/utils/date-helpers';
import { BookingStatus } from '../../domain/booking.aggregate';
import { ResourceType } from '../../domain/resource.types';
import {
  BookingNotFoundError,
  BookingForbiddenError,
  CancellationWindowExpiredError,
  InvalidBookingTransitionError,
} from '../../domain/errors/booking-domain.error';
import { CancelBookingAsCustomerUseCase } from './cancel-booking-as-customer.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000301';
const TENANT_B = '10000000-0000-4000-8000-000000000302';
const CUSTOMER_ID = '20000000-0000-4000-8000-000000000301';
const OTHER_CUSTOMER_ID = '20000000-0000-4000-8000-000000000302';
const CORRELATION_ID = 'corr-cancel-customer-test';

const ctx = {
  tenantId: TENANT_A,
  customerId: CUSTOMER_ID,
  correlationId: CORRELATION_ID,
  tenantCancellationWindowHours: 48,
};

describe('CancelBookingAsCustomerUseCase', () => {
  let bookingRepo: InMemoryBookingRepository;
  let transitionRepo: InMemoryBookingStatusTransitionRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let eventBus: InMemoryEventBus;
  let exceptionRepo: InMemoryFutureCommitmentExceptionRepository;
  let serviceRepo: InMemoryServiceRepository;
  let useCase: CancelBookingAsCustomerUseCase;

  beforeEach(() => {
    eventBus = new InMemoryEventBus();
    transitionRepo = new InMemoryBookingStatusTransitionRepository();
    bookingRepo = new InMemoryBookingRepository(eventBus, transitionRepo);
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    exceptionRepo = new InMemoryFutureCommitmentExceptionRepository();
    serviceRepo = new InMemoryServiceRepository();
    useCase = new CancelBookingAsCustomerUseCase(
      bookingRepo,
      occupancyRepo,
      new InMemoryTransactionManager(),
      exceptionRepo,
      new InMemoryTenantLock(),
      serviceRepo,
    );
  });

  it('records the cancellation as one audit row for the customer', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withCustomerId(CUSTOMER_ID)
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(new Date(`${futureDate(10)}T13:00:00.000Z`))
      .build();
    await bookingRepo.save(booking);

    await useCase.execute({ bookingId: booking.id, ...ctx });

    expect(transitionRepo.all()).toMatchObject([
      {
        bookingId: booking.id,
        fromStatus: 'APPROVED',
        toStatus: 'CANCELLED',
        actorType: 'CUSTOMER',
        actorId: CUSTOMER_ID,
        reason: null,
      },
    ]);
  });

  it('releases the booking line(s) occupancy row(s) on cancellation (M22-S03)', async () => {
    const scheduledAt = new Date(`${futureDate(10)}T13:00:00.000Z`);
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withCustomerId(CUSTOMER_ID)
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);
    occupancyRepo.seed(TENANT_A, booking.lines[0].lineId, {
      resourceId: 'resource-1',
      resourceType: ResourceType.LOCATION,
      resourceName: 'Localização Principal',
      legIndex: null,
      quantityPosition: null,
      selectionMode: 'NONE' as const,
      isBundleMember: false,
      gapMinutes: null,
      gapSource: null,
      startsAt: scheduledAt,
      endsAt: new Date(scheduledAt.getTime() + 30 * 60_000),
    });

    await useCase.execute({ bookingId: booking.id, ...ctx });

    const conflicting = await occupancyRepo.findConflictingResourceIds(TENANT_A, [
      {
        resourceId: 'resource-1',
        startsAt: scheduledAt,
        endsAt: new Date(scheduledAt.getTime() + 30 * 60_000),
      },
    ]);
    expect(conflicting).toEqual([]);
  });

  describe('cancelling an APPROVED booking', () => {
    it('cancels when scheduledAt is beyond the 48h window → CANCELLED', async () => {
      const scheduledAt = new Date(`${futureDate(10)}T13:00:00.000Z`);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
      expect(result.bookingId).toBe(booking.id);
    });

    it('persists CANCELLED status and sets cancelledBy + cancelledAt', async () => {
      const scheduledAt = new Date(`${futureDate(10)}T13:00:00.000Z`);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const saved = await bookingRepo.findById(booking.id, TENANT_A);
      expect(saved!.status).toBe(BookingStatus.CANCELLED);
      expect(saved!.cancelledBy).toBe(CUSTOMER_ID);
      expect(saved!.cancelledAt).not.toBeNull();
    });

    it('publishes BookingCancelled event with isBusiness=false', async () => {
      const scheduledAt = new Date(`${futureDate(10)}T13:00:00.000Z`);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const events = eventBus.published;
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe('BookingCancelled');
      const data = events[0].data as { isBusiness: boolean; cancelledBy: string };
      expect(data.isBusiness).toBe(false);
      expect(data.cancelledBy).toBe(CUSTOMER_ID);
    });

    it('throws CancellationWindowExpiredError when scheduledAt is inside the window', async () => {
      const scheduledAt = new Date(Date.now() + 60 * 60_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        CancellationWindowExpiredError,
      );
    });

    it('respects a custom 24h cancellation window from tenant settings', async () => {
      // scheduled in 25h — outside a 24h window, should succeed
      const scheduledAt = new Date(Date.now() + 25 * 60 * 60_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({
        bookingId: booking.id,
        ...ctx,
        tenantCancellationWindowHours: 24,
      });
      expect(result.status).toBe(BookingStatus.CANCELLED);
    });
  });

  // A booking whose lines point at services seeded with the given cancellation-window overrides
  // (null = inherit the tenant window), scheduled `hoursAhead` hours from now.
  async function seedBooking(
    overrides: Array<number | null>,
    hoursAhead: number,
    status: BookingStatus = BookingStatus.APPROVED,
  ) {
    const lines = [];
    for (const override of overrides) {
      const service = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy({ cancellationWindowHoursOverride: override })
        .build();
      await serviceRepo.save(service);
      lines.push(new BookingLineBuilder().withServiceId(service.id).build());
    }
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withCustomerId(CUSTOMER_ID)
      .withStatus(status)
      .withLines(lines)
      .withScheduledAt(new Date(Date.now() + hoursAhead * 60 * 60_000))
      .build();
    await bookingRepo.save(booking);
    return booking;
  }

  describe('per-service cancellation window override (TD66-S0)', () => {
    it('refuses inside a service override that is longer than the tenant window', async () => {
      const booking = await seedBooking([72], 60); // tenant 48h allows it, override 72h does not

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        CancellationWindowExpiredError,
      );
    });

    it('allows outside a service override that is longer than the tenant window', async () => {
      const booking = await seedBooking([72], 80);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });

    it('allows inside the tenant window when the service override is shorter', async () => {
      const booking = await seedBooking([2], 10); // tenant 48h would refuse, override 2h allows

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });

    it('refuses inside a shorter service override', async () => {
      const booking = await seedBooking([2], 1);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        CancellationWindowExpiredError,
      );
    });

    it('keeps using the tenant window when the service has no override', async () => {
      const booking = await seedBooking([null], 10);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        CancellationWindowExpiredError,
      );
    });

    it('treats an override of 0 as cancellable until the start, not as disabled', async () => {
      const booking = await seedBooking([0], 1);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });

    it('holds a multi-service booking to its largest effective window', async () => {
      // [2h override, inheriting 48h]: 10h ahead is inside the inheriting line's 48h window
      const booking = await seedBooking([2, null], 10);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        CancellationWindowExpiredError,
      );
    });

    it('never time-restricts a PENDING booking, whatever the override', async () => {
      const booking = await seedBooking([720], 1, BookingStatus.PENDING);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });

    it('never time-restricts an INFO_REQUESTED booking, whatever the override', async () => {
      const booking = await seedBooking([720], 1, BookingStatus.INFO_REQUESTED);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });

    it("ignores another tenant's service override", async () => {
      const foreign = new ServiceBuilder()
        .withTenantId(TENANT_B)
        .withBookingPolicy({ cancellationWindowHoursOverride: 720 })
        .build();
      await serviceRepo.save(foreign);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.APPROVED)
        .withLines([new BookingLineBuilder().withServiceId(foreign.id).build()])
        .withScheduledAt(new Date(Date.now() + 60 * 60 * 60_000))
        .build();
      await bookingRepo.save(booking);

      // 60h ahead is allowed by the tenant's 48h window; the foreign 720h override must not apply
      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });
  });

  describe('cancelling a PENDING booking', () => {
    it('cancels a PENDING booking with no time restriction', async () => {
      const scheduledAt = new Date(Date.now() + 30 * 60_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });
  });

  describe('cancelling an INFO_REQUESTED booking', () => {
    it('cancels an INFO_REQUESTED booking with no time restriction', async () => {
      const scheduledAt = new Date(Date.now() + 30 * 60_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.INFO_REQUESTED)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });
  });

  describe('error cases', () => {
    it('throws BookingNotFoundError when booking does not exist', async () => {
      await expect(
        useCase.execute({ bookingId: '00000000-0000-4000-8000-000000000000', ...ctx }),
      ).rejects.toThrow(BookingNotFoundError);
    });

    it('throws BookingForbiddenError when caller is not the booking owner', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(OTHER_CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        BookingForbiddenError,
      );
    });

    it('throws InvalidBookingTransitionError when booking is COMPLETED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.COMPLETED)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        InvalidBookingTransitionError,
      );
    });

    it('throws InvalidBookingTransitionError when booking is REJECTED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.REJECTED)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        InvalidBookingTransitionError,
      );
    });

    it('throws InvalidBookingTransitionError when booking is already CANCELLED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .withStatus(BookingStatus.CANCELLED)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        InvalidBookingTransitionError,
      );
    });

    it('tenant isolation: cannot cancel booking from another tenant', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_B)
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        BookingNotFoundError,
      );
    });
  });

  it("closes the booking's open worklist entries in the same transaction (M23-S48)", async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withCustomerId(CUSTOMER_ID)
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(new Date(`${futureDate(10)}T13:00:00.000Z`))
      .build();
    await bookingRepo.save(booking);
    const entry = new FutureCommitmentExceptionBuilder()
      .withTenantId(TENANT_A)
      .withAffectedId(booking.id)
      .build();
    await exceptionRepo.save(entry);

    await useCase.execute({ bookingId: booking.id, ...ctx });

    const closed = await exceptionRepo.findById(entry.id, TENANT_A);
    expect(closed?.status).toBe('DISMISSED');
    expect(closed?.resolutionReason).toBe('BOOKING_NO_LONGER_ACTIVE');
    expect(closed?.resolvedByStaffId).toBeNull();
  });
});
