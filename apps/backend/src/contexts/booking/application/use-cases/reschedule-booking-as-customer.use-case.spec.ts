import { createTestBookableUntilGuard } from '../../../../test/infrastructure/test-bookable-until-guard';
import { ScheduleClosureBuilder } from '../../../../test/builders/booking/schedule-closure.builder';
import { addDaysUTC, utcDateToLocalDate } from '../../../../shared/utils/calendar-date';
import {
  BookingOutsideBusinessHoursError,
  BookingSlotClosedError,
} from '../../domain/errors/booking-domain.error';
import { DEFAULT_TEST_BUSINESS_HOURS } from '../../../../test/utils/business-hours-fixtures';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { InMemoryFutureCommitmentExceptionRepository } from '../../../../test/repositories/booking/in-memory-future-commitment-exception.repository';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { createAutoBookingResourceFixtures } from '../../../../test/repositories/booking/auto-degenerate-fixtures';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryBookingQuoteRevisionRepository } from '../../../../test/repositories/booking/in-memory-booking-quote-revision.repository';
import {
  BookingBuilder,
  BookingLineBuilder,
  FutureCommitmentExceptionBuilder,
} from '../../../../test/builders/booking/index';
import { ServiceBuilder } from '../../../../test/builders/booking/service.builder';
import { futureDate, openSlotAt, pastDate } from '../../../../test/utils/date-helpers';
import { Money } from '../../../../shared/value-objects/money';
import { BookingStatus } from '../../domain/booking.aggregate';
import { ResourceType } from '../../domain/resource.types';
import { AvailabilityService } from '../../domain/services/availability.service';
import {
  BookingForbiddenError,
  BookingNotFoundError,
  BookingScheduledInPastError,
  BookingSlotUnavailableError,
  BookingTooFarAheadError,
  BookingTooSoonError,
  RescheduleWindowExpiredError,
} from '../../domain/errors/booking-domain.error';
import { BookingSlotConflictService } from '../services/booking-slot-conflict.service';
import { BookingQuoteService } from '../services/booking-quote.service';
import { RescheduleBookingAsCustomerUseCase } from './reschedule-booking-as-customer.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000601';
const TENANT_B = '10000000-0000-4000-8000-000000000602';
const CUSTOMER_ID = '20000000-0000-4000-8000-000000000601';
const OTHER_CUSTOMER_ID = '20000000-0000-4000-8000-000000000602';
const CORRELATION_ID = 'corr-reschedule-customer-test';
const DEFAULT_WINDOW_HOURS = 48;

const futureSlot = openSlotAt(5, 10);
const newFutureSlot = openSlotAt(6, 14);

describe('RescheduleBookingAsCustomerUseCase', () => {
  let bookingRepo: InMemoryBookingRepository;
  let fixtures: ReturnType<typeof createAutoBookingResourceFixtures>;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let quoteRevisionRepo: InMemoryBookingQuoteRevisionRepository;
  let eventBus: InMemoryEventBus;
  let exceptionRepo: InMemoryFutureCommitmentExceptionRepository;
  let closureRepo: InMemoryScheduleClosureRepository;
  let openingRepo: InMemoryScheduleOpeningRepository;
  let useCase: RescheduleBookingAsCustomerUseCase;
  let guardParts: ReturnType<typeof createTestBookableUntilGuard>;

  beforeEach(() => {
    guardParts = createTestBookableUntilGuard();
    eventBus = new InMemoryEventBus();
    bookingRepo = new InMemoryBookingRepository(eventBus);
    fixtures = createAutoBookingResourceFixtures();
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    quoteRevisionRepo = new InMemoryBookingQuoteRevisionRepository();
    exceptionRepo = new InMemoryFutureCommitmentExceptionRepository();
    closureRepo = new InMemoryScheduleClosureRepository();
    openingRepo = new InMemoryScheduleOpeningRepository();
    useCase = new RescheduleBookingAsCustomerUseCase(
      bookingRepo,
      fixtures.serviceRepo,
      fixtures.resourceRepo,
      occupancyRepo,
      quoteRevisionRepo,
      closureRepo,
      openingRepo,
      new AvailabilityService(),
      new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
      new BookingQuoteService(),
      new InMemoryTransactionManager(),
      exceptionRepo,
      guardParts.guard,
    );
  });

  function execute(overrides: Partial<Parameters<typeof useCase.execute>[0]> = {}) {
    return useCase.execute({
      bookingId: overrides.bookingId!,
      scheduledAt: newFutureSlot,
      tenantId: TENANT_A,
      customerId: CUSTOMER_ID,
      correlationId: CORRELATION_ID,
      timezone: 'America/Sao_Paulo',
      businessHours: DEFAULT_TEST_BUSINESS_HOURS,
      tenantServiceBufferMinutes: 60,
      tenantDefaultRescheduleWindowHours: DEFAULT_WINDOW_HOURS,
      tenantBookingWindow: { minBookingAdvanceHours: 0, maxBookingAdvanceDays: 90 },
      ...overrides,
    });
  }

  describe('happy path', () => {
    it('reschedules the caller-owned APPROVED booking and returns updated scheduledAt', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      const result = await execute({ bookingId: booking.id });

      expect(result.bookingId).toBe(booking.id);
      expect(result.status).toBe(BookingStatus.APPROVED);
      expect(result.scheduledAt).toBe(new Date(newFutureSlot).toISOString());
      expect(result.quoteRevision).toBeUndefined();
    });

    it('closes the entries whose resource the booking no longer occupies and keeps the others (M23-S48)', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);
      const locationId = fixtures.resourceRepo.ensureLocation(TENANT_A).id;
      const keptEntry = new FutureCommitmentExceptionBuilder()
        .withTenantId(TENANT_A)
        .withAffectedId(booking.id)
        .withSourceId(locationId)
        .build();
      const staleEntry = new FutureCommitmentExceptionBuilder()
        .withTenantId(TENANT_A)
        .withAffectedId(booking.id)
        .build();
      await exceptionRepo.save(keptEntry);
      await exceptionRepo.save(staleEntry);

      await execute({ bookingId: booking.id });

      const kept = await exceptionRepo.findById(keptEntry.id, TENANT_A);
      expect(kept?.status).toBe('OPEN');
      const closed = await exceptionRepo.findById(staleEntry.id, TENANT_A);
      expect(closed?.status).toBe('DISMISSED');
      expect(closed?.resolutionReason).toBe('RESOURCE_NO_LONGER_USED');
      expect(closed?.resolvedByStaffId).toBeNull();
    });

    it('publishes BookingRescheduled with isBusiness=false and rescheduledBy=customerId', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      await execute({ bookingId: booking.id });

      expect(eventBus.published).toHaveLength(1);
      const data = eventBus.published[0].data as { rescheduledBy: string; isBusiness: boolean };
      expect(data.rescheduledBy).toBe(CUSTOMER_ID);
      expect(data.isBusiness).toBe(false);
    });
  });

  describe('ownership', () => {
    it('throws BookingForbiddenError when the booking belongs to another customer', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(OTHER_CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      await expect(execute({ bookingId: booking.id })).rejects.toThrow(BookingForbiddenError);
    });
  });

  describe('reschedule-window eligibility (UC-069)', () => {
    it('throws RescheduleWindowExpiredError when inside the tenant default window', async () => {
      const nearFuture = new Date(Date.now() + 24 * 3_600_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(nearFuture)
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      await expect(execute({ bookingId: booking.id })).rejects.toThrow(
        RescheduleWindowExpiredError,
      );
    });

    it('uses the per-service rescheduleWindowHoursOverride instead of the tenant default when set', async () => {
      const serviceId = '30000000-0000-4000-8000-000000000601';
      const service = new ServiceBuilder()
        .withId(serviceId)
        .withTenantId(TENANT_A)
        .withBookingPolicy({ rescheduleWindowHoursOverride: 1 })
        .build();
      await fixtures.serviceRepo.save(service);
      const line = new BookingLineBuilder().withServiceId(serviceId).build();
      // 24h out: outside the tenant's 48h default, but inside the service's 1h override.
      const nearFuture = new Date(Date.now() + 24 * 3_600_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(nearFuture)
        .withCustomerId(CUSTOMER_ID)
        .withLines([line])
        .build();
      await bookingRepo.save(booking);

      await expect(execute({ bookingId: booking.id })).resolves.toBeDefined();
    });
  });

  describe('quote revisions (M23 Cluster 3)', () => {
    it('records a booking_quote_revisions row when durationMinutes changes the price', async () => {
      const serviceId = '30000000-0000-4000-8000-000000000602';
      const service = new ServiceBuilder()
        .withId(serviceId)
        .withTenantId(TENANT_A)
        .withPrice(Money.from(50, 'BRL'))
        .withDurationMinutes(30)
        .withBookingPolicy({
          durationPolicy: 'CUSTOMER_SELECTED',
          durationMinMinutes: 30,
          durationMaxMinutes: 120,
          durationIncrementMinutes: 30,
          pricingPolicy: 'PER_TIME_INCREMENT',
          pricingIncrementMinutes: 30,
          pricePerIncrementAmount: 50,
        })
        .build();
      await fixtures.serviceRepo.save(service);
      const line = new BookingLineBuilder()
        .withServiceId(serviceId)
        .withPriceAtBooking(Money.from(50, 'BRL'))
        .withDurationMinsAtBooking(30)
        .build();
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .withLines([line])
        .withTotalDurationMins(30)
        .withTotalPrice(Money.from(50, 'BRL'))
        .build();
      await bookingRepo.save(booking);

      const result = await execute({ bookingId: booking.id, durationMinutes: 90 });

      expect(result.quoteRevision).toEqual({
        revisionNo: 1,
        amount: { amount: '150.00', currency: 'BRL' },
      });
      const saved = await bookingRepo.findById(booking.id, TENANT_A);
      expect(saved!.lines[0].durationMinsAtBooking).toBe(90);
    });
  });

  describe('slot conflict', () => {
    it('throws BookingSlotUnavailableError when the new slot conflicts with another booking, original stays intact', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .withTotalDurationMins(30)
        .build();
      await bookingRepo.save(booking);

      const resource = fixtures.resourceRepo.ensureLocation(TENANT_A);
      const conflictAt = new Date(newFutureSlot);
      occupancyRepo.seed(TENANT_A, 'other-line-id', {
        resourceId: resource.id,
        resourceType: ResourceType.LOCATION,
        resourceName: resource.name,
        requirementId: null,
        legIndex: null,
        quantityPosition: null,
        selectionMode: 'NONE' as const,
        isBundleMember: false,
        gapMinutes: null,
        gapSource: null,
        startsAt: conflictAt,
        endsAt: new Date(conflictAt.getTime() + 60 * 60_000),
      });

      await expect(execute({ bookingId: booking.id })).rejects.toThrow(BookingSlotUnavailableError);

      const saved = await bookingRepo.findById(booking.id, TENANT_A);
      expect(saved!.scheduledAt.toISOString()).toBe(new Date(futureSlot).toISOString());
    });
  });

  describe('booking window (M23-S33)', () => {
    async function saveApprovedBooking(lines?: ReturnType<BookingLineBuilder['build']>[]) {
      const builder = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID);
      const booking = (lines ? builder.withLines(lines) : builder).build();
      await bookingRepo.save(booking);
      return booking;
    }

    it('throws BookingTooFarAheadError for a new start beyond the tenant maximum', async () => {
      const booking = await saveApprovedBooking();

      await expect(
        execute({ bookingId: booking.id, scheduledAt: `${futureDate(120)}T10:00:00.000Z` }),
      ).rejects.toThrow(BookingTooFarAheadError);
    });

    it('throws BookingTooSoonError for a new start inside the minimum notice', async () => {
      const booking = await saveApprovedBooking();

      await expect(
        execute({
          bookingId: booking.id,
          tenantBookingWindow: { minBookingAdvanceHours: 24 * 10, maxBookingAdvanceDays: 90 },
        }),
      ).rejects.toThrow(BookingTooSoonError);
    });

    it('honours a per-service maximum tighter than the tenant maximum', async () => {
      const serviceId = '30000000-0000-4000-8000-000000000602';
      await fixtures.serviceRepo.save(
        new ServiceBuilder()
          .withId(serviceId)
          .withTenantId(TENANT_A)
          .withBookingPolicy({ maxBookingAdvanceDaysOverride: 3 })
          .build(),
      );
      const booking = await saveApprovedBooking([
        new BookingLineBuilder().withServiceId(serviceId).build(),
      ]);

      await expect(execute({ bookingId: booking.id })).rejects.toThrow(BookingTooFarAheadError);
    });

    it('allows a new start inside the window', async () => {
      const booking = await saveApprovedBooking();

      await expect(execute({ bookingId: booking.id })).resolves.toBeDefined();
    });
  });

  describe('error cases', () => {
    it('throws BookingNotFoundError when booking does not exist', async () => {
      await expect(execute({ bookingId: '00000000-0000-4000-8000-000000000000' })).rejects.toThrow(
        BookingNotFoundError,
      );
    });

    it('throws BookingScheduledInPastError when scheduledAt is in the past', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      await expect(
        execute({ bookingId: booking.id, scheduledAt: `${pastDate(1)}T10:00:00.000Z` }),
      ).rejects.toThrow(BookingScheduledInPastError);
    });

    it('tenant isolation: cannot reschedule a booking from another tenant', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_B)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      await expect(execute({ bookingId: booking.id })).rejects.toThrow(BookingNotFoundError);
    });
  });

  describe('working hours and closures (TD50)', () => {
    const localDate = (instant: string) =>
      utcDateToLocalDate(new Date(instant), DEFAULT_TEST_BUSINESS_HOURS.timezone);

    async function approvedBooking() {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);
      return booking;
    }

    it('refuses a closed day and leaves the booking at its time', async () => {
      const booking = await approvedBooking();
      await closureRepo.save(
        new ScheduleClosureBuilder()
          .withTenantId(TENANT_A)
          .withDate(localDate(newFutureSlot))
          .build(),
      );

      await expect(execute({ bookingId: booking.id })).rejects.toBeInstanceOf(
        BookingSlotClosedError,
      );
      const saved = await bookingRepo.findById(booking.id, TENANT_A);
      expect(saved!.scheduledAt.toISOString()).toBe(new Date(futureSlot).toISOString());
    });

    it('refuses a start outside the working hours', async () => {
      const booking = await approvedBooking();

      await expect(
        execute({ bookingId: booking.id, scheduledAt: openSlotAt(6, 20) }),
      ).rejects.toBeInstanceOf(BookingOutsideBusinessHoursError);
    });

    it("tenant isolation: another tenant's closure does not refuse the reschedule", async () => {
      const booking = await approvedBooking();
      await closureRepo.save(
        new ScheduleClosureBuilder()
          .withTenantId(TENANT_B)
          .withDate(localDate(newFutureSlot))
          .build(),
      );

      const result = await execute({ bookingId: booking.id });

      expect(result.scheduledAt).toBe(new Date(newFutureSlot).toISOString());
    });
  });

  describe('the billing bookable-until cap (M26-S18b)', () => {
    const localDate = () =>
      utcDateToLocalDate(new Date(newFutureSlot), DEFAULT_TEST_BUSINESS_HOURS.timezone);
    const seedCap = (bookableUntil: string | null) =>
      guardParts.access.seed(TENANT_A, {
        status: 'ACTIVE',
        suspensionReason: null,
        operational: true,
        features: [{ key: 'BOOKING', tier: 'STANDARD' }],
        bookableUntil,
      });

    async function approvedBooking() {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(futureSlot))
        .withCustomerId(CUSTOMER_ID)
        .withTotalDurationMins(30)
        .build();
      await bookingRepo.save(booking);
      return booking;
    }

    it('refuses a customer reschedule whose new end is past the cap: nothing is saved, published or moved', async () => {
      const booking = await approvedBooking();
      const resource = fixtures.resourceRepo.ensureLocation(TENANT_A);
      const oldStart = new Date(futureSlot);
      const oldEnd = new Date(oldStart.getTime() + 30 * 60_000);
      await occupancyRepo.assign(
        TENANT_A,
        booking.lines[0].lineId,
        [
          {
            resourceId: resource.id,
            resourceType: ResourceType.LOCATION,
            resourceName: resource.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            selectionMode: 'NONE' as const,
            isBundleMember: false,
            gapMinutes: null,
            gapSource: null,
            startsAt: oldStart,
            endsAt: oldEnd,
          },
        ],
        'COMMITTED',
        null,
      );
      seedCap(localDate());

      await expect(execute({ bookingId: booking.id })).rejects.toBeInstanceOf(
        BookingTooFarAheadError,
      );

      // The in-memory repo shares the aggregate instance (the real transaction rolls it back), so
      // the proof the move never committed is that no save, event or occupancy move happened.
      expect(eventBus.published).toHaveLength(0);
      expect(
        await occupancyRepo.findConflictingResourceIds(TENANT_A, [
          { resourceId: resource.id, startsAt: oldStart, endsAt: oldEnd },
        ]),
      ).toEqual([resource.id]);
      const newStart = new Date(newFutureSlot);
      expect(
        await occupancyRepo.findConflictingResourceIds(TENANT_A, [
          {
            resourceId: resource.id,
            startsAt: newStart,
            endsAt: new Date(newStart.getTime() + 30 * 60_000),
          },
        ]),
      ).toEqual([]);
    });

    it('moves the booking when the new end is before the cap day', async () => {
      const booking = await approvedBooking();
      seedCap(addDaysUTC(localDate(), 2));

      const result = await execute({ bookingId: booking.id });

      expect(result.scheduledAt).toBe(new Date(newFutureSlot).toISOString());
    });

    it('is unchanged without a cap', async () => {
      const booking = await approvedBooking();
      seedCap(null);

      const result = await execute({ bookingId: booking.id });

      expect(result.scheduledAt).toBe(new Date(newFutureSlot).toISOString());
    });

    it('takes the shared lock for the tenant before the move (docs/LOCK_CATALOG.md B-U1)', async () => {
      const booking = await approvedBooking();

      await execute({ bookingId: booking.id });

      expect(guardParts.lock.calls).toEqual([{ mode: 'shared', tenantId: TENANT_A }]);
      expect(guardParts.access.getBookableUntilCalls).toEqual([TENANT_A]);
    });
  });
});
