import { createTestBookableUntilGuard } from '../../../../test/infrastructure/test-bookable-until-guard';
import { ScheduleClosureBuilder } from '../../../../test/builders/booking/schedule-closure.builder';
import { addDaysUTC, utcDateToLocalDate } from '../../../../shared/utils/calendar-date';
import {
  BookingOutsideBusinessHoursError,
  BookingSlotClosedError,
  BookingTooFarAheadError,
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
import { InMemoryBookingStatusTransitionRepository } from '../../../../test/repositories/booking/in-memory-booking-status-transition.repository';
import {
  BookingBuilder,
  BookingLineBuilder,
  FutureCommitmentExceptionBuilder,
  ResourceBuilder,
  ServiceBuilder,
} from '../../../../test/builders/booking/index';
import { openSlotAt } from '../../../../test/utils/date-helpers';
import { seedOccupancy } from '../../../../test/utils/occupancy-seed';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { BookingStatus } from '../../domain/booking.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { AvailabilityService } from '../../domain/services/availability.service';
import {
  BookingApprovalHoldExpiredError,
  BookingNotFoundError,
  BookingSlotUnavailableError,
  InvalidBookingTransitionError,
  BookingScheduledAtInvalidError,
  BookingScheduledInPastError,
} from '../../domain/errors/booking-domain.error';
import { BookingSlotConflictService } from '../services/booking-slot-conflict.service';
import { ApproveBookingUseCase } from './approve-booking.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000201';
const TENANT_B = '10000000-0000-4000-8000-000000000202';
const STAFF_ID = '20000000-0000-4000-8000-000000000201';
const CORRELATION_ID = 'corr-approve-test';
const TZ = 'America/Sao_Paulo';

const scheduledAt = new Date(openSlotAt(2, 10));

const ctx = {
  tenantId: TENANT_A,
  staffId: STAFF_ID,
  actorRole: 'STAFF' as const,
  correlationId: CORRELATION_ID,
  timezone: TZ,
  businessHours: DEFAULT_TEST_BUSINESS_HOURS,
  tenantServiceBufferMinutes: 60,
};

describe('ApproveBookingUseCase', () => {
  describe('approve()', () => {
    let bookingRepo: InMemoryBookingRepository;
    let transitionRepo: InMemoryBookingStatusTransitionRepository;
    let eventBus: InMemoryEventBus;
    let fixtures: ReturnType<typeof createAutoBookingResourceFixtures>;
    let occupancyRepo: InMemoryResourceOccupancyRepository;
    let exceptionRepo: InMemoryFutureCommitmentExceptionRepository;
    let closureRepo: InMemoryScheduleClosureRepository;
    let openingRepo: InMemoryScheduleOpeningRepository;
    let useCase: ApproveBookingUseCase;
    let guardParts: ReturnType<typeof createTestBookableUntilGuard>;

    beforeEach(() => {
      guardParts = createTestBookableUntilGuard();
      eventBus = new InMemoryEventBus();
      transitionRepo = new InMemoryBookingStatusTransitionRepository();
      bookingRepo = new InMemoryBookingRepository(eventBus, transitionRepo);
      fixtures = createAutoBookingResourceFixtures();
      occupancyRepo = new InMemoryResourceOccupancyRepository();
      exceptionRepo = new InMemoryFutureCommitmentExceptionRepository();
      closureRepo = new InMemoryScheduleClosureRepository();
      openingRepo = new InMemoryScheduleOpeningRepository();
      useCase = new ApproveBookingUseCase(
        bookingRepo,
        fixtures.serviceRepo,
        fixtures.resourceRepo,
        occupancyRepo,
        closureRepo,
        openingRepo,
        new AvailabilityService(),
        new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
        new InMemoryTransactionManager(),
        exceptionRepo,
        guardParts.guard,
      );
    });

    it('transitions PENDING → APPROVED and returns result', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.APPROVED);
      expect(result.bookingId).toBe(booking.id);
      expect(result.approvedAt).toBeDefined();
    });

    it('closes the entries whose resource the booking no longer occupies and keeps the others (M23-S48)', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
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

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const kept = await exceptionRepo.findById(keptEntry.id, TENANT_A);
      expect(kept?.status).toBe('OPEN');
      const closed = await exceptionRepo.findById(staleEntry.id, TENANT_A);
      expect(closed?.status).toBe('DISMISSED');
      expect(closed?.resolutionReason).toBe('RESOURCE_NO_LONGER_USED');
      expect(closed?.resolvedByStaffId).toBeNull();
    });

    describe('hold deadline (TD51)', () => {
      const holdCases: Array<[string, BookingStatus]> = [
        ['PENDING', BookingStatus.PENDING],
        ['INFO_REQUESTED', BookingStatus.INFO_REQUESTED],
      ];

      async function bookingWithHold(status: BookingStatus, holdExpiresAt: Date) {
        const booking = new BookingBuilder()
          .withTenantId(TENANT_A)
          .withScheduledAt(scheduledAt)
          .withStatus(status)
          .build();
        await bookingRepo.save(booking);
        await seedOccupancy(occupancyRepo, {
          tenantId: TENANT_A,
          bookingLineId: booking.lines[0].lineId,
          lockState: 'HOLD',
          holdExpiresAt,
          startsAt: scheduledAt,
        });
        return booking;
      }

      it.each(holdCases)(
        'refuses to approve a %s booking whose hold has passed, and commits nothing',
        async (_label, status) => {
          const booking = await bookingWithHold(status, new Date(Date.now() - 60_000));

          await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
            BookingApprovalHoldExpiredError,
          );

          const saved = await bookingRepo.findById(booking.id, TENANT_A);
          expect(saved?.status).toBe(status);
          const [row] = await occupancyRepo.findOccupancyByBookingLines(TENANT_A, [
            booking.lines[0].lineId,
          ]);
          expect(row.lockState).toBe('HOLD');
        },
      );

      it.each(holdCases)(
        'still approves a %s booking whose hold has not passed yet',
        async (_label, status) => {
          const booking = await bookingWithHold(status, new Date(Date.now() + 10 * 60_000));

          const result = await useCase.execute({ bookingId: booking.id, ...ctx });

          expect(result.status).toBe(BookingStatus.APPROVED);
        },
      );
    });

    it('transitions INFO_REQUESTED → APPROVED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .withStatus(BookingStatus.INFO_REQUESTED)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.APPROVED);
    });

    it('persists the approved status to the repository', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const saved = await bookingRepo.findById(booking.id, TENANT_A);
      expect(saved!.status).toBe(BookingStatus.APPROVED);
      expect(saved!.approvedBy).toBe(STAFF_ID);
      expect(saved!.approvedAt).not.toBeNull();
    });

    it('commits the HOLD occupancy row(s) to COMMITTED on approval', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);
      const resource = fixtures.resourceRepo.ensureLocation(TENANT_A);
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
            startsAt: scheduledAt,
            endsAt: new Date(scheduledAt.getTime() + 30 * 60_000),
          },
        ],
        'HOLD',
        new Date(Date.now() + 30 * 60_000),
      );

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const conflicting = await occupancyRepo.findConflictingResourceIds(TENANT_A, [
        {
          resourceId: resource.id,
          startsAt: scheduledAt,
          endsAt: new Date(scheduledAt.getTime() + 30 * 60_000),
        },
      ]);
      expect(conflicting).toEqual([resource.id]); // still occupied (now COMMITTED), just not HOLD anymore
    });

    // Approval re-resolves AUTO_ANY fresh (comment above on
    // ApproveBookingUseCase.resolveAndCheckCandidates) — without excluding the booking's OWN
    // existing HOLD from countActiveByResource, that HOLD counts as "workload" against the very
    // resource it's already holding, biasing the tie-break toward reassigning to a different
    // resource for no real reason. ownResource/tieBreakWinner are assigned by actual id comparison
    // (not hardcoded) so a self-counting bug deterministically loses the tie-break to the wrong
    // resource, rather than passing or failing by incidental uuidv7 ordering.
    it("excludes the booking's own HOLD from the AUTO_ANY workload tie-break on approval", async () => {
      const resourceX = new ResourceBuilder()
        .withTenantId(TENANT_A)
        .withType(ResourceType.ROOM)
        .build();
      const resourceY = new ResourceBuilder()
        .withTenantId(TENANT_A)
        .withType(ResourceType.ROOM)
        .build();
      await fixtures.resourceRepo.save(resourceX);
      await fixtures.resourceRepo.save(resourceY);
      const [tieBreakWinner, ownResource] = [resourceX, resourceY].sort((a, b) =>
        a.id.localeCompare(b.id),
      );

      const service = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBufferAfterMinutes(0)
        .withResourceRequirements([
          ResourceRequirement.create({
            type: ResourceType.ROOM,
            selectionMode: 'AUTO_ANY',
            resourcePoolIds: [ownResource.id, tieBreakWinner.id],
          }),
        ])
        .build();
      await fixtures.serviceRepo.save(service);

      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .withLines([new BookingLineBuilder().withServiceId(service.id).build()])
        .build();
      await bookingRepo.save(booking);

      const windowEnd = new Date(scheduledAt.getTime() + 30 * 60_000);
      // The booking's own existing HOLD, on ownResource — must be excluded from its own count.
      await occupancyRepo.assign(
        TENANT_A,
        booking.lines[0].lineId,
        [
          {
            resourceId: ownResource.id,
            resourceType: ResourceType.ROOM,
            resourceName: ownResource.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            selectionMode: 'AUTO_ANY' as const,
            isBundleMember: false,
            gapMinutes: null,
            gapSource: null,
            startsAt: scheduledAt,
            endsAt: windowEnd,
          },
        ],
        'HOLD',
        new Date(Date.now() + 30 * 60_000),
      );
      // A genuinely unrelated OTHER booking's occupancy on tieBreakWinner — real external workload.
      await occupancyRepo.assign(
        TENANT_A,
        'other-booking-line',
        [
          {
            resourceId: tieBreakWinner.id,
            resourceType: ResourceType.ROOM,
            resourceName: tieBreakWinner.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            selectionMode: 'AUTO_ANY' as const,
            isBundleMember: false,
            gapMinutes: null,
            gapSource: null,
            startsAt: scheduledAt,
            endsAt: windowEnd,
          },
        ],
        'COMMITTED',
        null,
      );

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const assignments = await occupancyRepo.findAssignmentsByBookingLines(TENANT_A, [
        booking.lines[0].lineId,
      ]);
      expect(assignments).toHaveLength(1);
      expect(assignments[0].resourceId).toBe(ownResource.id);
    });

    // docs/API_CONTRACTS.md: "duplicates are allowed (two Basic Wash lines = two cars)" — two
    // lines booking the SAME CUSTOMER_CHOICE service each hold a different customer-picked
    // resource. deriveResourceSelectionsFromAssignments() replays both existing assignments back
    // into resourceSelections for re-resolution; each line must keep its own original resource,
    // never collapse onto the first one or swap between lines.
    it('keeps each duplicate-service line on its own originally-chosen resource across approval replay', async () => {
      const staffA = new ResourceBuilder()
        .withTenantId(TENANT_A)
        .withType(ResourceType.ROOM)
        .build();
      const staffB = new ResourceBuilder()
        .withTenantId(TENANT_A)
        .withType(ResourceType.ROOM)
        .build();
      await fixtures.resourceRepo.save(staffA);
      await fixtures.resourceRepo.save(staffB);

      const service = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBufferAfterMinutes(0)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'CUSTOMER_CHOICE' }),
        ])
        .build();
      await fixtures.serviceRepo.save(service);

      const line1 = new BookingLineBuilder().withServiceId(service.id).build();
      const line2 = new BookingLineBuilder().withServiceId(service.id).build();
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .withLines([line1, line2])
        .build();
      await bookingRepo.save(booking);

      const line1End = new Date(scheduledAt.getTime() + line1.durationMinsAtBooking * 60_000);
      const line2End = new Date(line1End.getTime() + line2.durationMinsAtBooking * 60_000);
      // Deliberately assigned out of line order (line2's row written before line1's) — proves the
      // replay reads back in bookingLineIds' own order, not insertion/storage order, which a real
      // SQL backend never guarantees for rows tied on quantity_position (NULL for every
      // single-unit requirement, the common case).
      await occupancyRepo.assign(
        TENANT_A,
        line2.lineId,
        [
          {
            resourceId: staffB.id,
            resourceType: ResourceType.ROOM,
            resourceName: staffB.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            selectionMode: 'CUSTOMER_CHOICE' as const,
            isBundleMember: false,
            gapMinutes: null,
            gapSource: null,
            startsAt: line1End,
            endsAt: line2End,
          },
        ],
        'HOLD',
        new Date(Date.now() + 30 * 60_000),
      );
      await occupancyRepo.assign(
        TENANT_A,
        line1.lineId,
        [
          {
            resourceId: staffA.id,
            resourceType: ResourceType.ROOM,
            resourceName: staffA.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            selectionMode: 'CUSTOMER_CHOICE' as const,
            isBundleMember: false,
            gapMinutes: null,
            gapSource: null,
            startsAt: scheduledAt,
            endsAt: line1End,
          },
        ],
        'HOLD',
        new Date(Date.now() + 30 * 60_000),
      );

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const line1Assignments = await occupancyRepo.findAssignmentsByBookingLines(TENANT_A, [
        line1.lineId,
      ]);
      const line2Assignments = await occupancyRepo.findAssignmentsByBookingLines(TENANT_A, [
        line2.lineId,
      ]);
      expect(line1Assignments[0].resourceId).toBe(staffA.id);
      expect(line2Assignments[0].resourceId).toBe(staffB.id);
    });

    it('assigns a fresh COMMITTED occupancy row when the booking has no existing assignment at all (pre-M22-S03 legacy booking)', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);
      const resource = fixtures.resourceRepo.ensureLocation(TENANT_A);
      // No occupancyRepo.assign() call here — simulates a booking created before M22-S03 shipped
      // (or one BackfillResourceOccupancy skipped because it wasn't APPROVED yet), which never
      // got a REQUESTED/HOLD row through the normal request-time write path.

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const conflicting = await occupancyRepo.findConflictingResourceIds(TENANT_A, [
        {
          resourceId: resource.id,
          startsAt: scheduledAt,
          endsAt: new Date(scheduledAt.getTime() + booking.totalDurationMins * 60_000),
        },
      ]);
      expect(conflicting).toEqual([resource.id]);
    });

    it('commits occupancy for the freshly re-resolved resource, not a stale existing assignment, when the two diverge', async () => {
      const staleResource = new ResourceBuilder()
        .withTenantId(TENANT_A)
        .withType(ResourceType.ROOM)
        .build();
      const freshResource = new ResourceBuilder()
        .withTenantId(TENANT_A)
        .withType(ResourceType.ROOM)
        .build();
      await fixtures.resourceRepo.save(staleResource);
      await fixtures.resourceRepo.save(freshResource);
      const serviceId = '30000000-0000-4000-8000-000000000301';
      const service = new ServiceBuilder()
        .withId(serviceId)
        .withTenantId(TENANT_A)
        .withDurationMinutes(30)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ])
        .build();
      await fixtures.serviceRepo.save(service);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .withLines([new BookingLineBuilder().withServiceId(serviceId).build()])
        .build();
      await bookingRepo.save(booking);
      const bookingLineId = booking.lines[0].lineId;
      const windowEnd = new Date(scheduledAt.getTime() + 30 * 60_000);
      // Simulates request-time resolution having picked staleResource (the only active ROOM at
      // that moment), followed by an admin deactivating it before staff approves.
      await occupancyRepo.assign(
        TENANT_A,
        bookingLineId,
        [
          {
            resourceId: staleResource.id,
            resourceType: ResourceType.ROOM,
            resourceName: staleResource.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            selectionMode: 'NONE' as const,
            isBundleMember: false,
            gapMinutes: null,
            gapSource: null,
            startsAt: scheduledAt,
            endsAt: windowEnd,
          },
        ],
        'HOLD',
        new Date(Date.now() + 30 * 60_000),
      );
      staleResource.deactivate();
      await fixtures.resourceRepo.save(staleResource);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const staleConflicting = await occupancyRepo.findConflictingResourceIds(TENANT_A, [
        { resourceId: staleResource.id, startsAt: scheduledAt, endsAt: windowEnd },
      ]);
      expect(staleConflicting).toEqual([]);
      const freshConflicting = await occupancyRepo.findConflictingResourceIds(TENANT_A, [
        { resourceId: freshResource.id, startsAt: scheduledAt, endsAt: windowEnd },
      ]);
      expect(freshConflicting).toEqual([freshResource.id]);
    });

    it('allows approving with an alternate scheduledAt after a slot conflict', async () => {
      const originalScheduledAt = new Date(openSlotAt(2, 10));
      const retryScheduledAt = new Date(openSlotAt(2, 11));
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(originalScheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({
        bookingId: booking.id,
        scheduledAt: retryScheduledAt.toISOString(),
        ...ctx,
      });

      expect(result.status).toBe(BookingStatus.APPROVED);

      const saved = await bookingRepo.findById(booking.id, TENANT_A);
      expect(saved!.scheduledAt.toISOString()).toBe(retryScheduledAt.toISOString());
    });

    it('publishes BookingApproved event with serviceNameAtBooking in lineSummary', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const events = eventBus.published;
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe('BookingApproved');
      const data = events[0].data as { lineSummary: { serviceNameAtBooking: string }[] };
      expect(data.lineSummary[0].serviceNameAtBooking).toBeDefined();
    });

    it('throws BookingNotFoundError when booking does not exist', async () => {
      await expect(
        useCase.execute({ bookingId: '00000000-0000-4000-8000-000000000000', ...ctx }),
      ).rejects.toThrow(BookingNotFoundError);
    });

    it('throws InvalidBookingTransitionError when booking is COMPLETED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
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
        .withScheduledAt(scheduledAt)
        .withStatus(BookingStatus.REJECTED)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        InvalidBookingTransitionError,
      );
    });

    it('throws InvalidBookingTransitionError when booking is CANCELLED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .withStatus(BookingStatus.CANCELLED)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        InvalidBookingTransitionError,
      );
    });

    it('throws BookingSlotUnavailableError when slot overlaps an approved booking', async () => {
      const resource = fixtures.resourceRepo.ensureLocation(TENANT_A);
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
        startsAt: scheduledAt,
        endsAt: new Date(scheduledAt.getTime() + 60 * 60_000),
      });
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        BookingSlotUnavailableError,
      );
    });

    it('allows approval when existing slot is non-overlapping (adjacent)', async () => {
      const resource = fixtures.resourceRepo.ensureLocation(TENANT_A);
      const otherSlotAt = new Date(scheduledAt.getTime() + 30 * 60_000);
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
        startsAt: otherSlotAt,
        endsAt: new Date(otherSlotAt.getTime() + 30 * 60_000),
      });
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });
      expect(result.status).toBe(BookingStatus.APPROVED);
    });

    it('throws BookingScheduledInPastError when retrying with a past scheduledAt', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const pastScheduledAt = new Date(Date.now() - 60_000).toISOString();

      await expect(
        useCase.execute({ bookingId: booking.id, scheduledAt: pastScheduledAt, ...ctx }),
      ).rejects.toThrow(BookingScheduledInPastError);
    });

    it('throws BookingScheduledAtInvalidError when scheduledAt is malformed', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await expect(
        useCase.execute({ bookingId: booking.id, scheduledAt: 'not-a-date', ...ctx }),
      ).rejects.toThrow(BookingScheduledAtInvalidError);
    });

    it('tenant isolation: cannot approve booking from another tenant', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_B)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        BookingNotFoundError,
      );
    });

    it('records the approval as one audit row for the acting manager', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx, actorRole: 'MANAGER' });

      expect(transitionRepo.all()).toMatchObject([
        {
          bookingId: booking.id,
          fromStatus: 'PENDING',
          toStatus: 'APPROVED',
          actorType: 'MANAGER',
          actorId: STAFF_ID,
          reason: null,
        },
      ]);
    });

    it('logs "Booking approved" with tenantId, bookingId, and staffId', async () => {
      const logSpy = jest.spyOn(AppLogger.prototype, 'log').mockImplementation();
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(logSpy).toHaveBeenCalledWith('Booking approved', {
        tenantId: TENANT_A,
        bookingId: booking.id,
        staffId: STAFF_ID,
      });
    });

    describe('working hours and closures (TD50)', () => {
      const localDate = (instant: Date) =>
        utcDateToLocalDate(instant, DEFAULT_TEST_BUSINESS_HOURS.timezone);

      async function pendingBooking(at: Date = scheduledAt) {
        const booking = new BookingBuilder().withTenantId(TENANT_A).withScheduledAt(at).build();
        await bookingRepo.save(booking);
        return booking;
      }

      async function closeDayOf(instant: Date, tenantId = TENANT_A) {
        await closureRepo.save(
          new ScheduleClosureBuilder().withTenantId(tenantId).withDate(localDate(instant)).build(),
        );
      }

      it("refuses an approval at the booking's original time when that day has since been closed", async () => {
        const booking = await pendingBooking();
        await closeDayOf(scheduledAt);

        await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toBeInstanceOf(
          BookingSlotClosedError,
        );
        const saved = await bookingRepo.findById(booking.id, TENANT_A);
        expect(saved!.status).toBe(BookingStatus.PENDING);
      });

      it('refuses an approval at a new time on a closed day, staff or manager', async () => {
        const booking = await pendingBooking();
        const newAt = new Date(openSlotAt(3, 10));
        await closeDayOf(newAt);

        for (const actorRole of ['STAFF', 'MANAGER'] as const) {
          await expect(
            useCase.execute({
              bookingId: booking.id,
              ...ctx,
              actorRole,
              scheduledAt: newAt.toISOString(),
            }),
          ).rejects.toBeInstanceOf(BookingSlotClosedError);
        }
        const saved = await bookingRepo.findById(booking.id, TENANT_A);
        expect(saved!.status).toBe(BookingStatus.PENDING);
        expect(saved!.scheduledAt.toISOString()).toBe(scheduledAt.toISOString());
      });

      it('refuses an approval at a new time outside the working hours', async () => {
        const booking = await pendingBooking();

        await expect(
          useCase.execute({ bookingId: booking.id, ...ctx, scheduledAt: openSlotAt(3, 20) }),
        ).rejects.toBeInstanceOf(BookingOutsideBusinessHoursError);
      });

      it('approves with a new open time when the original day is closed', async () => {
        const booking = await pendingBooking();
        await closeDayOf(scheduledAt);
        const newAt = openSlotAt(3, 10);

        const result = await useCase.execute({ bookingId: booking.id, ...ctx, scheduledAt: newAt });

        expect(result.status).toBe(BookingStatus.APPROVED);
        const saved = await bookingRepo.findById(booking.id, TENANT_A);
        expect(saved!.scheduledAt.toISOString()).toBe(newAt);
      });

      it("tenant isolation: another tenant's closure does not refuse the approval", async () => {
        const booking = await pendingBooking();
        await closeDayOf(scheduledAt, TENANT_B);

        const result = await useCase.execute({ bookingId: booking.id, ...ctx });

        expect(result.status).toBe(BookingStatus.APPROVED);
      });
    });

    describe('the billing bookable-until cap (M26-S18b)', () => {
      const localDate = (instant: Date) =>
        utcDateToLocalDate(instant, DEFAULT_TEST_BUSINESS_HOURS.timezone);
      const newAt = new Date(openSlotAt(3, 10));
      const seedCap = (bookableUntil: string | null) =>
        guardParts.access.seed(TENANT_A, {
          status: 'ACTIVE',
          suspensionReason: null,
          operational: true,
          features: [{ key: 'BOOKING', tier: 'STANDARD' }],
          bookableUntil,
        });

      async function pendingBooking() {
        const booking = new BookingBuilder()
          .withTenantId(TENANT_A)
          .withScheduledAt(scheduledAt)
          .build();
        await bookingRepo.save(booking);
        return booking;
      }

      it('approves at the requested time without taking the lock or reading the cap, even when the booking already exceeds it', async () => {
        const booking = await pendingBooking();
        seedCap(localDate(scheduledAt));

        const result = await useCase.execute({ bookingId: booking.id, ...ctx });

        expect(result.status).toBe(BookingStatus.APPROVED);
        expect(guardParts.lock.calls).toEqual([]);
        expect(guardParts.access.getBookableUntilCalls).toEqual([]);
      });

      it("approves with a time equal to the booking's own start like an approval without one: nothing moves, so nothing is capped", async () => {
        const booking = await pendingBooking();
        seedCap(localDate(scheduledAt));

        const result = await useCase.execute({
          bookingId: booking.id,
          ...ctx,
          scheduledAt: scheduledAt.toISOString(),
        });

        expect(result.status).toBe(BookingStatus.APPROVED);
        expect(guardParts.lock.calls).toEqual([]);
      });

      it('refuses an approval at a new time whose end is past the cap and the booking stays PENDING', async () => {
        const booking = await pendingBooking();
        seedCap(localDate(newAt));

        await expect(
          useCase.execute({ bookingId: booking.id, ...ctx, scheduledAt: newAt.toISOString() }),
        ).rejects.toBeInstanceOf(BookingTooFarAheadError);

        const saved = await bookingRepo.findById(booking.id, TENANT_A);
        expect(saved!.status).toBe(BookingStatus.PENDING);
        expect(saved!.scheduledAt.toISOString()).toBe(scheduledAt.toISOString());
        expect(eventBus.published).toHaveLength(0);
      });

      it('approves at a new time whose end is before the cap day, taking the shared lock first', async () => {
        const booking = await pendingBooking();
        seedCap(addDaysUTC(localDate(newAt), 2));

        const result = await useCase.execute({
          bookingId: booking.id,
          ...ctx,
          scheduledAt: newAt.toISOString(),
        });

        expect(result.status).toBe(BookingStatus.APPROVED);
        const saved = await bookingRepo.findById(booking.id, TENANT_A);
        expect(saved!.scheduledAt.toISOString()).toBe(newAt.toISOString());
        expect(guardParts.lock.calls).toEqual([{ mode: 'shared', tenantId: TENANT_A }]);
      });

      it('approves at a new time unchanged without a cap', async () => {
        const booking = await pendingBooking();
        seedCap(null);

        const result = await useCase.execute({
          bookingId: booking.id,
          ...ctx,
          scheduledAt: newAt.toISOString(),
        });

        expect(result.status).toBe(BookingStatus.APPROVED);
      });
    });
  });
});
