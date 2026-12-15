import { createTestBookableUntilGuard } from '../../../../test/infrastructure/test-bookable-until-guard';
import { BookingErrorCode } from '@ikaro/types/protocol/errors';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { ScheduleClosureBuilder } from '../../../../test/builders/booking/schedule-closure.builder';
import { DEFAULT_TEST_BUSINESS_HOURS } from '../../../../test/utils/business-hours-fixtures';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryBookingQuoteRevisionRepository } from '../../../../test/repositories/booking/in-memory-booking-quote-revision.repository';
import { InMemoryRecurringBookingScheduleRepository } from '../../../../test/repositories/booking/in-memory-recurring-booking-schedule.repository';
import {
  FCE_OTHER_TENANT_ID,
  FCE_TENANT_ID as TENANT_ID,
  FutureCommitmentFixture,
} from '../../../../test/utils/future-commitment-fixture';
import { DomainEvent } from '../../../../shared/domain/domain-event';
import { FutureCommitmentExceptionBuilder } from '../../../../test/builders/booking/index';
import { BookingStatus } from '../../domain/booking.aggregate';
import { BookingResourceReassigned } from '../../domain/events/booking-resource-reassigned.event';
import { ResourceType } from '../../domain/resource.types';
import { AvailabilityService } from '../../domain/services/availability.service';
import { BookingSlotConflictService } from '../services/booking-slot-conflict.service';
import {
  ResolveFutureCommitmentExceptionsUseCase,
  ResolveFutureCommitmentExceptionsUseCaseInput,
} from './resolve-future-commitment-exceptions.use-case';

const STAFF_ID = '00000000-0000-7000-8000-0000000000aa';
const CORRELATION_ID = 'corr-resolve-1';
// Monday 10:00 in the tenant timezone, five days after the pinned clock (a Wednesday), so the
// default test tenant is open then and the target is later than the 48-hour booking in the fixture.
const OPEN_NEW_TIME = '2027-03-15T13:00:00.000Z';

describe('ResolveFutureCommitmentExceptionsUseCase', () => {
  let world: FutureCommitmentFixture;
  let closureRepo: InMemoryScheduleClosureRepository;
  let useCase: ResolveFutureCommitmentExceptionsUseCase;
  let published: DomainEvent[];
  let guardParts: ReturnType<typeof createTestBookableUntilGuard>;

  // Only Date is faked, pinned to 09:00 in the tenant timezone: the AUTO tie-break compares the
  // workload of the booking's local calendar day, so "+48h" and "+51h" must fall on the same day
  // whatever time the suite runs at.
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date('2027-03-10T12:00:00Z'),
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
        'queueMicrotask',
        'performance',
        'hrtime',
      ],
    });
    published = [];
    guardParts = createTestBookableUntilGuard();
    world = new FutureCommitmentFixture({
      publish: async (event) => {
        published.push(event as DomainEvent);
      },
    });
    closureRepo = new InMemoryScheduleClosureRepository();
    useCase = new ResolveFutureCommitmentExceptionsUseCase(
      world.exceptionRepo,
      world.bookingRepo,
      world.serviceRepo,
      world.resourceRepo,
      world.occupancyRepo,
      new InMemoryBookingQuoteRevisionRepository(),
      new InMemoryRecurringBookingScheduleRepository(),
      world.tenantLock,
      new InMemoryTenantAdmittedTransaction(),
      new AvailabilityService(),
      new BookingSlotConflictService(world.occupancyRepo, world.tenantLock),
      closureRepo,
      new InMemoryScheduleOpeningRepository(),
      guardParts.guard,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Raises the worklist the way a real deactivation would: seed the bookings, deactivate the
  // source, run the shared raise step.
  async function raiseFor(resourceId: string): Promise<string[]> {
    const resource = (await world.resourceRepo.findById(resourceId, TENANT_ID))!;
    resource.deactivate();
    await world.resourceRepo.save(resource);
    await world.raise.raiseForResource({
      tenantId: TENANT_ID,
      resourceId,
      correlationId: CORRELATION_ID,
    });
    const entries = await world.exceptionRepo.findByTenant(TENANT_ID, { status: 'OPEN' });
    return entries.sort((a, b) => a.affectedId.localeCompare(b.affectedId)).map((e) => e.id);
  }

  const resolve = (
    overrides: Partial<ResolveFutureCommitmentExceptionsUseCaseInput> &
      Pick<ResolveFutureCommitmentExceptionsUseCaseInput, 'exceptionIds' | 'resolutionType'>,
  ) =>
    useCase.execute({
      tenantId: TENANT_ID,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
      timezone: 'America/Sao_Paulo',
      businessHours: DEFAULT_TEST_BUSINESS_HOURS,
      tenantServiceBufferMinutes: 60,
      ...overrides,
    });

  async function occupiedResourceIds(bookingId: string): Promise<string[]> {
    const booking = (await world.bookingRepo.findById(bookingId, TENANT_ID))!;
    const rows = await world.occupancyRepo.findOccupancyByBookingLines(
      TENANT_ID,
      booking.lines.map((l) => l.lineId),
    );
    return rows.map((r) => r.resourceId);
  }

  describe('KEEP', () => {
    it('resolves the entry and leaves the booking and its occupancy untouched', async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'KEEP',
        reason: 'the customer will use another room',
      });

      expect(results).toEqual([{ exceptionId: entryId, outcome: 'RESOLVED' }]);
      const entry = (await world.exceptionRepo.findById(entryId, TENANT_ID))!;
      expect(entry.status).toBe('RESOLVED');
      expect(entry.resolutionType).toBe('KEEP');
      expect(entry.resolutionReason).toBe('the customer will use another room');
      expect(entry.resolvedByStaffId).toBe(STAFF_ID);
      expect((await world.bookingRepo.findById(booking.id, TENANT_ID))!.status).toBe(
        BookingStatus.APPROVED,
      );
      expect(await occupiedResourceIds(booking.id)).toEqual([source.id]);
    });
  });

  describe('CANCEL', () => {
    it('cancels the booking as staff, releases its occupancy and resolves the entry', async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'CANCEL',
        reason: 'room closed',
      });

      expect(results[0].outcome).toBe('RESOLVED');
      const cancelled = (await world.bookingRepo.findById(booking.id, TENANT_ID))!;
      expect(cancelled.status).toBe(BookingStatus.CANCELLED);
      expect(cancelled.cancelledBy).toBe(STAFF_ID);
      expect(cancelled.cancellationReason).toBe('room closed');
      expect(await occupiedResourceIds(booking.id)).toEqual([]);
      expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.resolutionType).toBe(
        'CANCEL',
      );
    });

    it('keeps the entry open when the booking can no longer be cancelled', async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);
      const stored = (await world.bookingRepo.findById(booking.id, TENANT_ID))!;
      stored.cancel({ type: 'STAFF', id: STAFF_ID }, CORRELATION_ID);
      await world.bookingRepo.save(stored);

      const { results } = await resolve({ exceptionIds: [entryId], resolutionType: 'CANCEL' });

      expect(results).toEqual([
        {
          exceptionId: entryId,
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.INVALID_TRANSITION,
        },
      ]);
      expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.status).toBe('OPEN');
    });
    describe('sibling entries of the same booking (M23-S48)', () => {
      // A booking whose second resource was deactivated at another time: a second OPEN entry about
      // the same booking, which no cancel through the worklist used to touch.
      async function addSiblingEntry(bookingId: string): Promise<string> {
        const other = await world.addResource('Sala 2');
        const sibling = new FutureCommitmentExceptionBuilder()
          .withTenantId(TENANT_ID)
          .withAffectedId(bookingId)
          .withSourceId(other.id)
          .build();
        await world.exceptionRepo.save(sibling);
        return sibling.id;
      }

      it('resolves the selected entry as the manager and dismisses the sibling as the system', async () => {
        const source = await world.addResource('Sala 1');
        const service = await world.addService();
        const booking = await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        const siblingId = await addSiblingEntry(booking.id);

        await resolve({ exceptionIds: [entryId], resolutionType: 'CANCEL', reason: 'closed' });

        const selected = (await world.exceptionRepo.findById(entryId, TENANT_ID))!;
        expect(selected.status).toBe('RESOLVED');
        expect(selected.resolvedByStaffId).toBe(STAFF_ID);
        const sibling = (await world.exceptionRepo.findById(siblingId, TENANT_ID))!;
        expect(sibling.status).toBe('DISMISSED');
        expect(sibling.resolutionReason).toBe('BOOKING_NO_LONGER_ACTIVE');
        expect(sibling.resolvedByStaffId).toBeNull();
      });

      it('reports both ids of a bulk cancel as resolved, not the second as still open', async () => {
        const source = await world.addResource('Sala 1');
        const service = await world.addService();
        const booking = await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        const siblingId = await addSiblingEntry(booking.id);

        const { results } = await resolve({
          exceptionIds: [entryId, siblingId],
          resolutionType: 'CANCEL',
        });

        expect(results).toEqual([
          { exceptionId: entryId, outcome: 'RESOLVED' },
          { exceptionId: siblingId, outcome: 'RESOLVED' },
        ]);
        expect((await world.bookingRepo.findById(booking.id, TENANT_ID))!.status).toBe(
          BookingStatus.CANCELLED,
        );
      });

      it('still reports a closed entry as still open when its booking was not cancelled', async () => {
        const source = await world.addResource('Sala 1');
        const service = await world.addService();
        const booking = await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        await resolve({ exceptionIds: [entryId], resolutionType: 'KEEP' });

        const { results } = await resolve({ exceptionIds: [entryId], resolutionType: 'CANCEL' });

        expect(results[0].outcome).toBe('STILL_OPEN');
        expect((await world.bookingRepo.findById(booking.id, TENANT_ID))!.status).toBe(
          BookingStatus.APPROVED,
        );
      });

      it('takes the resource locks before the entry row lock', async () => {
        const source = await world.addResource('Sala 1');
        const service = await world.addService();
        await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        const order: string[] = [];
        const lockResources = world.tenantLock.lockResources.bind(world.tenantLock);
        jest.spyOn(world.tenantLock, 'lockResources').mockImplementation((tenantId, ids) => {
          order.push('lock-resources');
          return lockResources(tenantId, ids);
        });
        const lockEntry = world.exceptionRepo.findByIdForUpdate.bind(world.exceptionRepo);
        jest.spyOn(world.exceptionRepo, 'findByIdForUpdate').mockImplementation((id, tenantId) => {
          order.push('lock-entry');
          return lockEntry(id, tenantId);
        });

        await resolve({ exceptionIds: [entryId], resolutionType: 'CANCEL' });

        expect(order.indexOf('lock-resources')).toBeGreaterThanOrEqual(0);
        expect(order.indexOf('lock-resources')).toBeLessThan(order.indexOf('lock-entry'));
      });
    });
  });

  describe('REASSIGN', () => {
    it('never asks for a lock on the deactivated source resource (M23-S48, docs/LOCK_CATALOG H2)', async () => {
      const source = await world.addResource('Sala 1');
      const target = await world.addResource('Sala 2');
      const service = await world.addService();
      await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);
      const asked: string[] = [];
      const lockResources = world.tenantLock.lockResources.bind(world.tenantLock);
      jest.spyOn(world.tenantLock, 'lockResources').mockImplementation((tenantId, ids) => {
        asked.push(...ids);
        return lockResources(tenantId, ids);
      });

      await resolve({
        exceptionIds: [entryId],
        resolutionType: 'REASSIGN',
        target: { resourceId: target.id },
      });

      expect(asked).not.toContain(source.id);
    });

    it("is not gated by a closure on the booking's own day: the time does not change (TD50)", async () => {
      const source = await world.addResource('Sala 1');
      const target = await world.addResource('Sala 2');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source, startsInHours: 48 });
      const [entryId] = await raiseFor(source.id);
      await closureRepo.save(
        new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate('2027-03-12').build(),
      );

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'REASSIGN',
        target: { resourceId: target.id },
      });

      expect(results).toEqual([{ exceptionId: entryId, outcome: 'RESOLVED' }]);
      expect(await occupiedResourceIds(booking.id)).toEqual([target.id]);
    });

    it('moves the occupancy to the chosen resource at the same window and leaves the booking untouched', async () => {
      const source = await world.addResource('Sala 1');
      const target = await world.addResource('Sala 2');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source });
      const scheduledAt = booking.scheduledAt.getTime();
      const [before] = await world.occupancyRepo.findOccupancyByBookingLines(
        TENANT_ID,
        booking.lines.map((l) => l.lineId),
      );
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'REASSIGN',
        target: { resourceId: target.id },
      });

      expect(results[0].outcome).toBe('RESOLVED');
      const [after] = await world.occupancyRepo.findOccupancyByBookingLines(
        TENANT_ID,
        booking.lines.map((l) => l.lineId),
      );
      expect(after.resourceId).toBe(target.id);
      expect(after.resourceName).toBe('Sala 2');
      expect(after.startsAt).toEqual(before.startsAt);
      expect(after.endsAt).toEqual(before.endsAt);
      expect(after.lockState).toBe(before.lockState);
      const untouched = (await world.bookingRepo.findById(booking.id, TENANT_ID))!;
      expect(untouched.scheduledAt.getTime()).toBe(scheduledAt);
      expect(untouched.status).toBe(BookingStatus.APPROVED);
      expect(untouched.clearDomainEvents()).toHaveLength(0);
    });

    describe('customer notification event (M23-S23)', () => {
      const reassigned = () =>
        published.filter(
          (e): e is BookingResourceReassigned => e instanceof BookingResourceReassigned,
        );

      it('records one BookingResourceReassigned per moved booking, naming the resource when it is disclosed', async () => {
        const source = await world.addResource('Sala 1');
        const target = await world.addResource('Sala 2');
        const service = await world.addService();
        const first = await world.addBooking({ service, resource: source, startsInHours: 48 });
        const second = await world.addBooking({ service, resource: source, startsInHours: 72 });
        const entryIds = await raiseFor(source.id);
        published.length = 0;

        const { results } = await resolve({
          exceptionIds: entryIds,
          resolutionType: 'REASSIGN',
          target: { resourceId: target.id },
          reason: 'Internal: room closed for repairs',
        });

        expect(results.map((r) => r.outcome)).toEqual(['RESOLVED', 'RESOLVED']);
        const events = reassigned();
        expect(events.map((e) => e.data.bookingId).sort()).toEqual([first.id, second.id].sort());
        for (const event of events) {
          expect(event.data.newResourceName).toBe('Sala 2');
          expect(event.data.reassignedBy).toBe(STAFF_ID);
          expect(event.correlationId).toBe(CORRELATION_ID);
          expect(JSON.stringify(event.data)).not.toContain('repairs');
        }
        expect(published.some((e) => e.eventName === 'BookingRescheduled')).toBe(false);
      });

      it('leaves the resource name out for a fungible-pool requirement', async () => {
        const source = await world.addResource('Sala 1');
        const target = await world.addResource('Sala 2');
        const service = await world.addService(
          ResourceType.ROOM,
          null,
          TENANT_ID,
          'AUTO_FUNGIBLE_POOL',
        );
        await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        published.length = 0;

        await resolve({
          exceptionIds: [entryId],
          resolutionType: 'REASSIGN',
          target: { resourceId: target.id },
        });

        expect(reassigned()).toHaveLength(1);
        expect(reassigned()[0].data.newResourceName).toBeNull();
      });

      it('records nothing for an entry that stays open', async () => {
        const source = await world.addResource('Sala 1');
        const service = await world.addService();
        await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        published.length = 0;

        const { results } = await resolve({
          exceptionIds: [entryId],
          resolutionType: 'REASSIGN',
          target: { mode: 'AUTO' },
        });

        expect(results[0].outcome).toBe('STILL_OPEN');
        expect(reassigned()).toHaveLength(0);
      });

      it("never records an event for another tenant's entry (tenant isolation)", async () => {
        const source = await world.addResource('Sala 1');
        const target = await world.addResource('Sala 2');
        const service = await world.addService();
        await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        published.length = 0;

        const { results } = await resolve({
          tenantId: FCE_OTHER_TENANT_ID,
          exceptionIds: [entryId],
          resolutionType: 'REASSIGN',
          target: { resourceId: target.id },
        });

        expect(results[0]).toMatchObject({
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.EXCEPTION_NOT_FOUND,
        });
        expect(reassigned()).toHaveLength(0);
        expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.status).toBe('OPEN');
      });

      it('records nothing for KEEP', async () => {
        const source = await world.addResource('Sala 1');
        const service = await world.addService();
        await world.addBooking({ service, resource: source });
        const [entryId] = await raiseFor(source.id);
        published.length = 0;

        await resolve({ exceptionIds: [entryId], resolutionType: 'KEEP' });

        expect(reassigned()).toHaveLength(0);
      });
    });

    it('with AUTO picks the least-loaded free resource of the same type', async () => {
      const source = await world.addResource('Sala 1');
      const busyDay = await world.addResource('Sala 2');
      const idle = await world.addResource('Sala 3');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source, startsInHours: 48 });
      // Sala 2 is free at the booking's window but already carries work on the same day.
      await world.addBooking({ service, resource: busyDay, startsInHours: 51, durationMins: 30 });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'REASSIGN',
        target: { mode: 'AUTO' },
      });

      expect(results[0].outcome).toBe('RESOLVED');
      expect(await occupiedResourceIds(booking.id)).toEqual([idle.id]);
    });

    it('keeps an entry open when AUTO finds every eligible resource busy', async () => {
      const source = await world.addResource('Sala 1');
      const other = await world.addResource('Sala 2');
      const service = await world.addService();
      await world.addBooking({ service, resource: source, startsInHours: 48 });
      await world.addBooking({ service, resource: other, startsInHours: 48 });
      const entryIds = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: entryIds,
        resolutionType: 'REASSIGN',
        target: { mode: 'AUTO' },
      });

      expect(results).toEqual([
        {
          exceptionId: entryIds[0],
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.EXCEPTION_REASSIGN_TARGET_INVALID,
        },
      ]);
    });

    it('bulk: resolves the bookings that fit, keeps the conflicting one open and reports each', async () => {
      const source = await world.addResource('Sala 1');
      const target = await world.addResource('Sala 2');
      const service = await world.addService();
      const bookings = [
        await world.addBooking({ service, resource: source, startsInHours: 24 }),
        await world.addBooking({ service, resource: source, startsInHours: 48 }),
        await world.addBooking({ service, resource: source, startsInHours: 72 }),
      ];
      // Sala 2 is taken exactly when the middle booking happens.
      await world.addBooking({ service, resource: target, startsInHours: 48 });
      const entryIds = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: entryIds,
        resolutionType: 'REASSIGN',
        target: { resourceId: target.id },
      });

      const byEntry = new Map(results.map((r) => [r.exceptionId, r]));
      expect(results).toHaveLength(3);
      const outcomes = results.map((r) => r.outcome).sort();
      expect(outcomes).toEqual(['RESOLVED', 'RESOLVED', 'STILL_OPEN']);
      const stillOpen = results.find((r) => r.outcome === 'STILL_OPEN')!;
      expect(stillOpen.errorCode).toBe(BookingErrorCode.EXCEPTION_REASSIGN_TARGET_INVALID);
      expect((await world.exceptionRepo.findById(stillOpen.exceptionId, TENANT_ID))!.status).toBe(
        'OPEN',
      );
      // The two that fit really moved; the conflicting one stayed on the source.
      const movedIds: string[] = [];
      for (const booking of bookings) {
        const ids = await occupiedResourceIds(booking.id);
        if (ids[0] === target.id) movedIds.push(booking.id);
      }
      expect(movedIds).toHaveLength(2);
      expect(byEntry.size).toBe(3);
    });

    it.each([
      [
        'an inactive resource',
        async (w: FutureCommitmentFixture) => {
          const r = await w.addResource('Inativa');
          r.deactivate();
          await w.resourceRepo.save(r);
          return { target: r, pool: null as string[] | null };
        },
      ],
      [
        'a resource of another type',
        async (w: FutureCommitmentFixture) => ({
          target: await w.addResource('Instrutor', ResourceType.STAFF),
          pool: null as string[] | null,
        }),
      ],
      [
        'a resource outside the requirement pool',
        async (w: FutureCommitmentFixture) => {
          const other = await w.addResource('Fora do pool');
          return { target: other, pool: ['00000000-0000-7000-8000-00000000ffff'] };
        },
      ],
    ])('rejects %s as the target and keeps the entry open', async (_label, makeTarget) => {
      const source = await world.addResource('Sala 1');
      const { target, pool } = await makeTarget(world);
      const service = await world.addService(ResourceType.ROOM, pool ? [...pool, source.id] : null);
      const booking = await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'REASSIGN',
        target: { resourceId: target.id },
      });

      expect(results).toEqual([
        {
          exceptionId: entryId,
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.EXCEPTION_REASSIGN_TARGET_INVALID,
        },
      ]);
      expect(await occupiedResourceIds(booking.id)).toEqual([source.id]);
    });
  });

  describe('RESCHEDULE', () => {
    describe('lock order (M23-S48, docs/LOCK_CATALOG H2)', () => {
      async function setup() {
        const source = await world.addResource('Sala 1');
        await world.addResource('Sala 2');
        const service = await world.addService();
        await world.addBooking({ service, resource: source, startsInHours: 48 });
        const [entryId] = await raiseFor(source.id);
        return { source, entryId, newTime: OPEN_NEW_TIME };
      }

      it('takes the resource locks before the entry row lock', async () => {
        const { entryId, newTime } = await setup();
        const order: string[] = [];
        const lockResources = world.tenantLock.lockResources.bind(world.tenantLock);
        jest.spyOn(world.tenantLock, 'lockResources').mockImplementation((tenantId, ids) => {
          order.push('lock-resources');
          return lockResources(tenantId, ids);
        });
        const lockEntry = world.exceptionRepo.findByIdForUpdate.bind(world.exceptionRepo);
        jest.spyOn(world.exceptionRepo, 'findByIdForUpdate').mockImplementation((id, tenantId) => {
          order.push('lock-entry');
          return lockEntry(id, tenantId);
        });

        await resolve({
          exceptionIds: [entryId],
          resolutionType: 'RESCHEDULE',
          scheduledAt: newTime,
        });

        expect(order.indexOf('lock-resources')).toBeGreaterThanOrEqual(0);
        expect(order.indexOf('lock-resources')).toBeLessThan(order.indexOf('lock-entry'));
      });

      it('a resource that becomes eligible after the resource locks is neither locked nor chosen', async () => {
        const { entryId, newTime } = await setup();
        const calls: string[][] = [];
        const lockResources = world.tenantLock.lockResources.bind(world.tenantLock);
        jest.spyOn(world.tenantLock, 'lockResources').mockImplementation((tenantId, ids) => {
          calls.push([...ids]);
          return lockResources(tenantId, ids);
        });
        // A room is added between the resource locks and the entry row lock.
        let lateId = '';
        const lockEntry = world.exceptionRepo.findByIdForUpdate.bind(world.exceptionRepo);
        jest
          .spyOn(world.exceptionRepo, 'findByIdForUpdate')
          .mockImplementation(async (id, tenantId) => {
            lateId = (await world.addResource('Sala tardia')).id;
            return lockEntry(id, tenantId);
          });

        await resolve({
          exceptionIds: [entryId],
          resolutionType: 'RESCHEDULE',
          scheduledAt: newTime,
        });

        expect(lateId).not.toBe('');
        expect(calls.flat()).not.toContain(lateId);
        const held = new Set(calls[0]);
        for (const later of calls.slice(1)) {
          for (const id of later) expect(held.has(id)).toBe(true);
        }
      });

      it('holds the entry resource and the old resources in the first lock call, and later calls only ask for ids already held', async () => {
        const { source, entryId, newTime } = await setup();
        const calls: string[][] = [];
        const lockResources = world.tenantLock.lockResources.bind(world.tenantLock);
        jest.spyOn(world.tenantLock, 'lockResources').mockImplementation((tenantId, ids) => {
          calls.push([...ids]);
          return lockResources(tenantId, ids);
        });

        await resolve({
          exceptionIds: [entryId],
          resolutionType: 'RESCHEDULE',
          scheduledAt: newTime,
        });

        expect(calls.length).toBeGreaterThan(1);
        expect(calls[0]).toContain(source.id);
        const held = new Set(calls[0]);
        for (const later of calls.slice(1)) {
          for (const id of later) expect(held.has(id)).toBe(true);
        }
      });
    });

    describe('working hours and closures (TD50)', () => {
      async function setup() {
        const source = await world.addResource('Sala 1');
        const replacement = await world.addResource('Sala 2');
        const service = await world.addService();
        const booking = await world.addBooking({ service, resource: source, startsInHours: 48 });
        const [entryId] = await raiseFor(source.id);
        return { source, replacement, booking, entryId };
      }

      async function expectStillOpen(entryId: string, bookingId: string, startsAt: number) {
        expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.status).toBe('OPEN');
        const unchanged = (await world.bookingRepo.findById(bookingId, TENANT_ID))!;
        expect(unchanged.scheduledAt.getTime()).toBe(startsAt);
      }

      it('keeps the entry open with BOOKING_SLOT_CLOSED when the chosen day is closed, whoever resolves', async () => {
        const { booking, entryId } = await setup();
        const startsAt = booking.scheduledAt.getTime();
        await closureRepo.save(
          new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate('2027-03-15').build(),
        );

        const { results } = await resolve({
          exceptionIds: [entryId],
          resolutionType: 'RESCHEDULE',
          scheduledAt: OPEN_NEW_TIME,
          actorRole: 'MANAGER',
        });

        expect(results).toEqual([
          {
            exceptionId: entryId,
            outcome: 'STILL_OPEN',
            errorCode: BookingErrorCode.SLOT_CLOSED,
          },
        ]);
        await expectStillOpen(entryId, booking.id, startsAt);
      });

      it('keeps the entry open with BOOKING_OUTSIDE_BUSINESS_HOURS when the chosen time is off hours', async () => {
        const { booking, entryId } = await setup();
        const startsAt = booking.scheduledAt.getTime();

        const { results } = await resolve({
          exceptionIds: [entryId],
          resolutionType: 'RESCHEDULE',
          scheduledAt: '2027-03-15T23:00:00.000Z',
        });

        expect(results).toEqual([
          {
            exceptionId: entryId,
            outcome: 'STILL_OPEN',
            errorCode: BookingErrorCode.OUTSIDE_BUSINESS_HOURS,
          },
        ]);
        await expectStillOpen(entryId, booking.id, startsAt);
      });

      it("tenant isolation: another tenant's closure does not refuse the reschedule", async () => {
        const { entryId } = await setup();
        await closureRepo.save(
          new ScheduleClosureBuilder()
            .withTenantId(FCE_OTHER_TENANT_ID)
            .withDate('2027-03-15')
            .build(),
        );

        const { results } = await resolve({
          exceptionIds: [entryId],
          resolutionType: 'RESCHEDULE',
          scheduledAt: OPEN_NEW_TIME,
        });

        expect(results).toEqual([{ exceptionId: entryId, outcome: 'RESOLVED' }]);
      });
    });

    it('moves an APPROVED booking to the chosen time and re-resolves its resource', async () => {
      const source = await world.addResource('Sala 1');
      const replacement = await world.addResource('Sala 2');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source, startsInHours: 48 });
      const [entryId] = await raiseFor(source.id);
      const newTime = OPEN_NEW_TIME;

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      });

      expect(results).toEqual([{ exceptionId: entryId, outcome: 'RESOLVED' }]);
      const moved = (await world.bookingRepo.findById(booking.id, TENANT_ID))!;
      expect(moved.scheduledAt.toISOString()).toBe(newTime);
      expect(await occupiedResourceIds(booking.id)).toEqual([replacement.id]);
      expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.resolutionType).toBe(
        'RESCHEDULE',
      );
    });

    it('refuses a booking that is not APPROVED and keeps the entry open', async () => {
      const source = await world.addResource('Sala 1');
      await world.addResource('Sala 2');
      const service = await world.addService();
      await world.addBooking({
        service,
        resource: source,
        status: BookingStatus.PENDING,
        lockState: 'HOLD',
      });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: OPEN_NEW_TIME,
      });

      expect(results).toEqual([
        {
          exceptionId: entryId,
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.INVALID_TRANSITION,
        },
      ]);
    });

    it('refuses a time that is not a valid date, and keeps the entry open', async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: 'not-a-date',
      });

      expect(results[0]).toEqual({
        exceptionId: entryId,
        outcome: 'STILL_OPEN',
        errorCode: BookingErrorCode.SCHEDULED_AT_INVALID,
      });
      expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.status).toBe('OPEN');
    });

    it('refuses a time in the past', async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: new Date(Date.now() - 3_600_000).toISOString(),
      });

      expect(results[0]).toEqual({
        exceptionId: entryId,
        outcome: 'STILL_OPEN',
        errorCode: BookingErrorCode.SCHEDULED_IN_PAST,
      });
    });
  });

  describe('per-entry guards', () => {
    it('reports an unknown entry without failing the batch', async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);
      const unknown = '00000000-0000-7000-8000-00000000dead';

      const { results } = await resolve({
        exceptionIds: [unknown, entryId],
        resolutionType: 'KEEP',
      });

      expect(results).toEqual([
        {
          exceptionId: unknown,
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.EXCEPTION_NOT_FOUND,
        },
        { exceptionId: entryId, outcome: 'RESOLVED' },
      ]);
    });

    it('never resolves an entry twice', async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);
      await resolve({ exceptionIds: [entryId], resolutionType: 'KEEP' });

      const { results } = await resolve({ exceptionIds: [entryId], resolutionType: 'CANCEL' });

      expect(results).toEqual([
        {
          exceptionId: entryId,
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.EXCEPTION_ALREADY_RESOLVED,
        },
      ]);
    });

    it("cannot see another tenant's entry (tenant isolation)", async () => {
      const source = await world.addResource('Sala 1');
      const service = await world.addService();
      await world.addBooking({ service, resource: source });
      const [entryId] = await raiseFor(source.id);

      const { results } = await resolve({
        tenantId: FCE_OTHER_TENANT_ID,
        exceptionIds: [entryId],
        resolutionType: 'CANCEL',
      });

      expect(results[0].errorCode).toBe(BookingErrorCode.EXCEPTION_NOT_FOUND);
      expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.status).toBe('OPEN');
    });
  });

  describe('the billing bookable-until cap (M26-S18b)', () => {
    // OPEN_NEW_TIME is 10:00 on 2027-03-15 in the tenant timezone, so a cap on that day refuses it.
    const seedCap = (bookableUntil: string | null) =>
      guardParts.access.seed(TENANT_ID, {
        status: 'ACTIVE',
        suspensionReason: null,
        operational: true,
        features: [{ key: 'BOOKING', tier: 'STANDARD' }],
        bookableUntil,
      });

    async function setup() {
      const source = await world.addResource('Sala 1');
      const replacement = await world.addResource('Sala 2');
      const service = await world.addService();
      const booking = await world.addBooking({ service, resource: source, startsInHours: 48 });
      const [entryId] = await raiseFor(source.id);
      return { source, replacement, booking, entryId };
    }

    it('keeps the entry open with BOOKING_TOO_FAR_AHEAD when the chosen time ends past the cap, and moves nothing', async () => {
      const { source, booking, entryId } = await setup();
      seedCap('2027-03-15');

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: OPEN_NEW_TIME,
      });

      expect(results).toEqual([
        {
          exceptionId: entryId,
          outcome: 'STILL_OPEN',
          errorCode: BookingErrorCode.TOO_FAR_AHEAD,
        },
      ]);
      expect((await world.exceptionRepo.findById(entryId, TENANT_ID))!.status).toBe('OPEN');
      expect(await occupiedResourceIds(booking.id)).toEqual([source.id]);
      expect(published.map((event) => event.eventName)).not.toContain('BookingRescheduled');
    });

    it('resolves the entry normally when the chosen time ends before the cap day', async () => {
      const { replacement, booking, entryId } = await setup();
      seedCap('2027-03-18');

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: OPEN_NEW_TIME,
      });

      expect(results).toEqual([{ exceptionId: entryId, outcome: 'RESOLVED' }]);
      expect(await occupiedResourceIds(booking.id)).toEqual([replacement.id]);
    });

    it('is unchanged without a cap', async () => {
      const { entryId } = await setup();
      seedCap(null);

      const { results } = await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: OPEN_NEW_TIME,
      });

      expect(results).toEqual([{ exceptionId: entryId, outcome: 'RESOLVED' }]);
    });

    it('takes the shared lock for the tenant before any resource lock when rescheduling (docs/LOCK_CATALOG.md B-U1)', async () => {
      const { entryId } = await setup();
      const order: string[] = [];
      const lockResources = world.tenantLock.lockResources.bind(world.tenantLock);
      jest.spyOn(world.tenantLock, 'lockResources').mockImplementation((tenantId, ids) => {
        order.push(`resources:${guardParts.lock.calls.length}`);
        return lockResources(tenantId, ids);
      });

      await resolve({
        exceptionIds: [entryId],
        resolutionType: 'RESCHEDULE',
        scheduledAt: OPEN_NEW_TIME,
      });

      expect(guardParts.lock.calls.length).toBeGreaterThan(0);
      expect(guardParts.lock.calls.every((call) => call.mode === 'shared')).toBe(true);
      // Every resource lock was asked for after the shared lock was already held.
      expect(order.length).toBeGreaterThan(0);
      expect(order.every((entry) => entry !== 'resources:0')).toBe(true);
    });

    it('takes no bookable-until lock for CANCEL (it only frees capacity)', async () => {
      const { entryId } = await setup();

      await resolve({ exceptionIds: [entryId], resolutionType: 'CANCEL' });

      expect(guardParts.lock.calls).toEqual([]);
      expect(guardParts.access.getBookableUntilCalls).toEqual([]);
    });

    it('takes no bookable-until lock for REASSIGN (the time does not change)', async () => {
      const { replacement, entryId } = await setup();

      await resolve({
        exceptionIds: [entryId],
        resolutionType: 'REASSIGN',
        target: { resourceId: replacement.id },
      });

      expect(guardParts.lock.calls).toEqual([]);
      expect(guardParts.access.getBookableUntilCalls).toEqual([]);
    });
  });
});
