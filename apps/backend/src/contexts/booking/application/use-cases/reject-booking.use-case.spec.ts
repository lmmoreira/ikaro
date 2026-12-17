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
import { futureDate } from '../../../../test/utils/date-helpers';
import { BookingStatus } from '../../domain/booking.aggregate';
import { ResourceType } from '../../domain/resource.types';
import {
  BookingNotFoundError,
  BookingRejectionReasonTooShortError,
  InvalidBookingTransitionError,
} from '../../domain/errors/booking-domain.error';
import { RejectBookingUseCase } from './reject-booking.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000301';
const TENANT_B = '10000000-0000-4000-8000-000000000302';
const STAFF_ID = '20000000-0000-4000-8000-000000000301';
const CORRELATION_ID = 'corr-reject-test';
const VALID_REASON = 'Service unavailable for that date';

const scheduledAt = new Date(`${futureDate(2)}T13:00:00.000Z`);

describe('RejectBookingUseCase', () => {
  let bookingRepo: InMemoryBookingRepository;
  let transitionRepo: InMemoryBookingStatusTransitionRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let eventBus: InMemoryEventBus;
  let exceptionRepo: InMemoryFutureCommitmentExceptionRepository;
  let useCase: RejectBookingUseCase;

  beforeEach(() => {
    eventBus = new InMemoryEventBus();
    transitionRepo = new InMemoryBookingStatusTransitionRepository();
    bookingRepo = new InMemoryBookingRepository(eventBus, transitionRepo);
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    exceptionRepo = new InMemoryFutureCommitmentExceptionRepository();
    useCase = new RejectBookingUseCase(
      bookingRepo,
      occupancyRepo,
      new InMemoryTransactionManager(),
      exceptionRepo,
      new InMemoryTenantLock(),
    );
  });

  it('releases the booking line(s) occupancy row(s) on rejection (M22-S03)', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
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
      startsAt: scheduledAt,
      endsAt: new Date(scheduledAt.getTime() + 30 * 60_000),
    });

    await useCase.execute({
      bookingId: booking.id,
      reason: VALID_REASON,
      tenantId: TENANT_A,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
    });

    const conflicting = await occupancyRepo.findConflictingResourceIds(TENANT_A, [
      {
        resourceId: 'resource-1',
        startsAt: scheduledAt,
        endsAt: new Date(scheduledAt.getTime() + 30 * 60_000),
      },
    ]);
    expect(conflicting).toEqual([]);
  });

  it('records the rejection reason as one audit row for the acting staff member', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);

    await useCase.execute({
      bookingId: booking.id,
      reason: VALID_REASON,
      tenantId: TENANT_A,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
    });

    expect(transitionRepo.all()).toMatchObject([
      {
        bookingId: booking.id,
        fromStatus: 'PENDING',
        toStatus: 'REJECTED',
        actorType: 'STAFF',
        actorId: STAFF_ID,
        reason: VALID_REASON,
      },
    ]);
  });

  it('transitions PENDING → REJECTED and returns result with rejectedAt', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);

    const result = await useCase.execute({
      bookingId: booking.id,
      reason: VALID_REASON,
      tenantId: TENANT_A,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
    });

    expect(result.status).toBe(BookingStatus.REJECTED);
    expect(result.bookingId).toBe(booking.id);
    expect(result.rejectedAt).toBeDefined();
  });

  it('transitions INFO_REQUESTED → REJECTED', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .withStatus(BookingStatus.INFO_REQUESTED)
      .build();
    await bookingRepo.save(booking);

    const result = await useCase.execute({
      bookingId: booking.id,
      reason: VALID_REASON,
      tenantId: TENANT_A,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
    });

    expect(result.status).toBe(BookingStatus.REJECTED);
  });

  it('persists rejectedBy, rejectedAt, and rejectionReason', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);

    await useCase.execute({
      bookingId: booking.id,
      reason: VALID_REASON,
      tenantId: TENANT_A,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
    });

    const saved = await bookingRepo.findById(booking.id, TENANT_A);
    expect(saved!.rejectedBy).toBe(STAFF_ID);
    expect(saved!.rejectedAt).not.toBeNull();
    expect(saved!.rejectionReason).toBe(VALID_REASON);
  });

  it('publishes BookingRejected event with reason and rejectedBy', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);

    await useCase.execute({
      bookingId: booking.id,
      reason: VALID_REASON,
      tenantId: TENANT_A,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
    });

    expect(eventBus.published).toHaveLength(1);
    expect(eventBus.published[0].eventName).toBe('BookingRejected');
    const data = eventBus.published[0].data as { reason: string; rejectedBy: string };
    expect(data.reason).toBe(VALID_REASON);
    expect(data.rejectedBy).toBe(STAFF_ID);
  });

  it('throws BookingRejectionReasonTooShortError when reason is too short', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId: booking.id,
        reason: 'short',
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(BookingRejectionReasonTooShortError);
  });

  it('throws BookingRejectionReasonTooShortError when reason is empty', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId: booking.id,
        reason: '',
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(BookingRejectionReasonTooShortError);
  });

  it('throws BookingNotFoundError when booking does not exist', async () => {
    await expect(
      useCase.execute({
        bookingId: '00000000-0000-4000-8000-000000000000',
        reason: VALID_REASON,
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(BookingNotFoundError);
  });

  it('throws InvalidBookingTransitionError when booking is APPROVED', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .withStatus(BookingStatus.APPROVED)
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId: booking.id,
        reason: VALID_REASON,
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(InvalidBookingTransitionError);
  });

  it('throws InvalidBookingTransitionError when booking is COMPLETED', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .withStatus(BookingStatus.COMPLETED)
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId: booking.id,
        reason: VALID_REASON,
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(InvalidBookingTransitionError);
  });

  it('throws InvalidBookingTransitionError when booking is already REJECTED', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .withStatus(BookingStatus.REJECTED)
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId: booking.id,
        reason: VALID_REASON,
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(InvalidBookingTransitionError);
  });

  it('throws InvalidBookingTransitionError when booking is CANCELLED', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .withStatus(BookingStatus.CANCELLED)
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId: booking.id,
        reason: VALID_REASON,
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(InvalidBookingTransitionError);
  });

  it('tenant isolation: cannot reject a booking from another tenant', async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_B)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId: booking.id,
        reason: VALID_REASON,
        tenantId: TENANT_A,
        staffId: STAFF_ID,
        actorRole: 'STAFF',
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow(BookingNotFoundError);
  });

  it("closes the booking's open worklist entries in the same transaction (M23-S48)", async () => {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withScheduledAt(scheduledAt)
      .build();
    await bookingRepo.save(booking);
    const entry = new FutureCommitmentExceptionBuilder()
      .withTenantId(TENANT_A)
      .withAffectedId(booking.id)
      .build();
    await exceptionRepo.save(entry);

    await useCase.execute({
      bookingId: booking.id,
      reason: VALID_REASON,
      tenantId: TENANT_A,
      staffId: STAFF_ID,
      actorRole: 'STAFF',
      correlationId: CORRELATION_ID,
    });

    const closed = await exceptionRepo.findById(entry.id, TENANT_A);
    expect(closed?.status).toBe('DISMISSED');
    expect(closed?.resolutionReason).toBe('BOOKING_NO_LONGER_ACTIVE');
    expect(closed?.resolvedByStaffId).toBeNull();
  });
});
