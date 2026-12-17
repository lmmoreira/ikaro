import { InMemoryFutureCommitmentExceptionRepository } from '../../../../test/repositories/booking/in-memory-future-commitment-exception.repository';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryBookingStatusTransitionRepository } from '../../../../test/repositories/booking/in-memory-booking-status-transition.repository';
import {
  BookingBuilder,
  FutureCommitmentExceptionBuilder,
} from '../../../../test/builders/booking/index';
import { BookingStatus } from '../../domain/booking.aggregate';
import { ResourceType } from '../../domain/resource.types';
import {
  BookingNotFoundError,
  InvalidBookingTransitionError,
} from '../../domain/errors/booking-domain.error';
import { CancelBookingAsAdminUseCase } from './cancel-booking-as-admin.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000401';
const TENANT_B = '10000000-0000-4000-8000-000000000402';
const STAFF_ID = '20000000-0000-4000-8000-000000000401';
const CORRELATION_ID = 'corr-cancel-admin-test';

const ctx = {
  tenantId: TENANT_A,
  staffId: STAFF_ID,
  actorRole: 'STAFF' as const,
  correlationId: CORRELATION_ID,
};

describe('CancelBookingAsAdminUseCase', () => {
  let bookingRepo: InMemoryBookingRepository;
  let transitionRepo: InMemoryBookingStatusTransitionRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let eventBus: InMemoryEventBus;
  let exceptionRepo: InMemoryFutureCommitmentExceptionRepository;
  let useCase: CancelBookingAsAdminUseCase;

  beforeEach(() => {
    eventBus = new InMemoryEventBus();
    transitionRepo = new InMemoryBookingStatusTransitionRepository();
    bookingRepo = new InMemoryBookingRepository(eventBus, transitionRepo);
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    exceptionRepo = new InMemoryFutureCommitmentExceptionRepository();
    useCase = new CancelBookingAsAdminUseCase(
      bookingRepo,
      occupancyRepo,
      new InMemoryTransactionManager(),
      exceptionRepo,
      new InMemoryTenantLock(),
    );
  });

  it('releases the booking line(s) occupancy row(s) on cancellation (M22-S03)', async () => {
    const booking = new BookingBuilder().withTenantId(TENANT_A).build();
    await bookingRepo.save(booking);
    occupancyRepo.seed(TENANT_A, booking.lines[0].lineId, {
      resourceId: 'resource-1',
      resourceType: ResourceType.LOCATION,
      resourceName: 'Localização Principal',
      requirementId: null,
      legIndex: null,
      quantityPosition: null,
      selectionMode: 'NONE' as const,
      isBundleMember: false,
      gapMinutes: null,
      gapSource: null,
      startsAt: new Date('2026-06-01T13:00:00.000Z'),
      endsAt: new Date('2026-06-01T13:30:00.000Z'),
    });

    await useCase.execute({ bookingId: booking.id, ...ctx });

    const conflicting = await occupancyRepo.findConflictingResourceIds(TENANT_A, [
      {
        resourceId: 'resource-1',
        startsAt: new Date('2026-06-01T13:00:00.000Z'),
        endsAt: new Date('2026-06-01T13:30:00.000Z'),
      },
    ]);
    expect(conflicting).toEqual([]);
  });

  it('records the cancellation as one audit row for the acting manager, with its reason', async () => {
    const booking = new BookingBuilder().withTenantId(TENANT_A).build();
    await bookingRepo.save(booking);

    await useCase.execute({
      bookingId: booking.id,
      ...ctx,
      actorRole: 'MANAGER',
      reason: 'Cliente pediu para cancelar',
    });

    expect(transitionRepo.all()).toMatchObject([
      {
        bookingId: booking.id,
        fromStatus: 'PENDING',
        toStatus: 'CANCELLED',
        actorType: 'MANAGER',
        actorId: STAFF_ID,
        reason: 'Cliente pediu para cancelar',
      },
    ]);
  });

  describe('cancelling a PENDING booking', () => {
    it('cancels the booking and returns CANCELLED status', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
      expect(result.bookingId).toBe(booking.id);
    });

    it('persists CANCELLED status and sets cancelledBy + cancelledAt', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const saved = await bookingRepo.findById(booking.id, TENANT_A);
      expect(saved!.status).toBe(BookingStatus.CANCELLED);
      expect(saved!.cancelledBy).toBe(STAFF_ID);
      expect(saved!.cancelledAt).not.toBeNull();
    });
  });

  describe('cancelling an APPROVED booking', () => {
    it('cancels an APPROVED booking scheduled in 1 hour — no window constraint', async () => {
      const nearFuture = new Date(Date.now() + 60 * 60_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(nearFuture)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });
  });

  describe('cancelling an INFO_REQUESTED booking', () => {
    it('cancels an INFO_REQUESTED booking', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.INFO_REQUESTED)
        .build();
      await bookingRepo.save(booking);

      const result = await useCase.execute({ bookingId: booking.id, ...ctx });

      expect(result.status).toBe(BookingStatus.CANCELLED);
    });
  });

  describe('BookingCancelled event', () => {
    it('publishes BookingCancelled with isBusiness=true', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const events = eventBus.published;
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe('BookingCancelled');
      const data = events[0].data as {
        isBusiness: boolean;
        cancelledBy: string;
        reason: string | null;
      };
      expect(data.isBusiness).toBe(true);
      expect(data.cancelledBy).toBe(STAFF_ID);
    });

    it('includes the reason in the event when provided', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, reason: 'Staff unavailable', ...ctx });

      const events = eventBus.published;
      const data = events[0].data as { reason: string | null };
      expect(data.reason).toBe('Staff unavailable');
    });

    it('sets reason to null in the event when no reason is provided', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      await useCase.execute({ bookingId: booking.id, ...ctx });

      const events = eventBus.published;
      const data = events[0].data as { reason: string | null };
      expect(data.reason).toBeNull();
    });
  });

  describe('error cases', () => {
    it('throws BookingNotFoundError when booking does not exist', async () => {
      await expect(
        useCase.execute({ bookingId: '00000000-0000-4000-8000-000000000000', ...ctx }),
      ).rejects.toThrow(BookingNotFoundError);
    });

    it('throws InvalidBookingTransitionError when booking is COMPLETED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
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
        .withStatus(BookingStatus.CANCELLED)
        .build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        InvalidBookingTransitionError,
      );
    });

    it('tenant isolation: cannot cancel a booking from another tenant', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_B).build();
      await bookingRepo.save(booking);

      await expect(useCase.execute({ bookingId: booking.id, ...ctx })).rejects.toThrow(
        BookingNotFoundError,
      );
    });
  });

  it("closes the booking's open worklist entries in the same transaction, with no manager action (M23-S48)", async () => {
    const booking = new BookingBuilder().withTenantId(TENANT_A).build();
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
