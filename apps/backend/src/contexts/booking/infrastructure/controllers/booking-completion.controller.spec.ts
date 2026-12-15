import { createTestBookableUntilGuard } from '../../../../test/infrastructure/test-bookable-until-guard';
import { openSlotAt } from '../../../../test/utils/date-helpers';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { InMemoryFutureCommitmentExceptionRepository } from '../../../../test/repositories/booking/in-memory-future-commitment-exception.repository';
import { HttpException, HttpStatus } from '@nestjs/common';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { createAutoBookingResourceFixtures } from '../../../../test/repositories/booking/auto-degenerate-fixtures';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { AvailabilityService } from '../../domain/services/availability.service';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryBookingQuoteRevisionRepository } from '../../../../test/repositories/booking/in-memory-booking-quote-revision.repository';
import { InMemoryBookingStatusTransitionRepository } from '../../../../test/repositories/booking/in-memory-booking-status-transition.repository';
import { BookingBuilder } from '../../../../test/builders/booking/index';
import { RequestContextBuilder } from '../../../../test/factories/request-context.factory';
import { BookingCompletionController } from './booking-completion.controller';
import { CancelBookingAsCustomerUseCase } from '../../application/use-cases/cancel-booking-as-customer.use-case';
import { CancelBookingAsAdminUseCase } from '../../application/use-cases/cancel-booking-as-admin.use-case';
import { RescheduleBookingUseCase } from '../../application/use-cases/reschedule-booking.use-case';
import { RescheduleBookingAsCustomerUseCase } from '../../application/use-cases/reschedule-booking-as-customer.use-case';
import { CompleteBookingUseCase } from '../../application/use-cases/complete-booking.use-case';
import { MarkBookingNoShowUseCase } from '../../application/use-cases/mark-booking-no-show.use-case';
import { CorrectBookingNoShowUseCase } from '../../application/use-cases/correct-booking-no-show.use-case';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { StaffOrManagerRoleGuard } from '../../../../shared/guards/staff-or-manager-role.guard';
import { BookingSlotConflictService } from '../../application/services/booking-slot-conflict.service';
import { BookingQuoteService } from '../../application/services/booking-quote.service';
import { PhotoExistenceService } from '../../application/services/photo-existence.service';
import { BookingStatus } from '../../domain/booking.aggregate';
import { BookingLineBuilder } from '../../../../test/builders/booking/booking-line.builder';
import { Money } from '../../../../shared/value-objects/money';
import { InMemoryTenantStorageOperationRepository } from '../../../../test/repositories/shared/in-memory-tenant-storage-operation.repository';

const CUSTOMER_ID = '40000000-0000-4000-8000-000000000110';

const TENANT_A = '10000000-0000-4000-8000-000000000110';
const TENANT_B = '10000000-0000-4000-8000-000000000111';
const STAFF_ID = '20000000-0000-4000-8000-000000000112';
const CORRELATION_ID = 'corr-booking-ctrl-test';

describe('BookingCompletionController', () => {
  let controller: BookingCompletionController;
  let customerController: BookingCompletionController;
  let bookingRepo: InMemoryBookingRepository;
  let transitionRepo: InMemoryBookingStatusTransitionRepository;
  let storageService: InMemoryStorageService;

  beforeEach(() => {
    transitionRepo = new InMemoryBookingStatusTransitionRepository();
    bookingRepo = new InMemoryBookingRepository(undefined, transitionRepo);
    storageService = new InMemoryStorageService();
    const staffCtx = new RequestContextBuilder()
      .withTenantId(TENANT_A)
      .withCorrelationId(CORRELATION_ID)
      .withActorId(STAFF_ID)
      .withActorRole('MANAGER')
      .build();
    const customerCtx = new RequestContextBuilder()
      .withTenantId(TENANT_A)
      .withCorrelationId(CORRELATION_ID)
      .withActorId(CUSTOMER_ID)
      .withActorRole('CUSTOMER')
      .build();

    const fixtures = createAutoBookingResourceFixtures();
    const occupancyRepo = new InMemoryResourceOccupancyRepository();
    const quoteRevisionRepo = new InMemoryBookingQuoteRevisionRepository();

    const buildController = (ctx: typeof staffCtx) =>
      new BookingCompletionController(
        ctx,
        new CancelBookingAsCustomerUseCase(
          bookingRepo,
          occupancyRepo,
          new InMemoryTenantAdmittedTransaction(),
          new InMemoryFutureCommitmentExceptionRepository(),
          new InMemoryTenantLock(),
          fixtures.serviceRepo,
        ),
        new CancelBookingAsAdminUseCase(
          bookingRepo,
          occupancyRepo,
          new InMemoryTenantAdmittedTransaction(),
          new InMemoryFutureCommitmentExceptionRepository(),
          new InMemoryTenantLock(),
        ),
        new RescheduleBookingUseCase(
          bookingRepo,
          fixtures.serviceRepo,
          fixtures.resourceRepo,
          occupancyRepo,
          quoteRevisionRepo,
          new InMemoryScheduleClosureRepository(),
          new InMemoryScheduleOpeningRepository(),
          new AvailabilityService(),
          new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
          new BookingQuoteService(),
          new InMemoryTenantAdmittedTransaction(),
          new InMemoryFutureCommitmentExceptionRepository(),
          createTestBookableUntilGuard().guard,
        ),
        new RescheduleBookingAsCustomerUseCase(
          bookingRepo,
          fixtures.serviceRepo,
          fixtures.resourceRepo,
          occupancyRepo,
          quoteRevisionRepo,
          new InMemoryScheduleClosureRepository(),
          new InMemoryScheduleOpeningRepository(),
          new AvailabilityService(),
          new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
          new BookingQuoteService(),
          new InMemoryTenantAdmittedTransaction(),
          new InMemoryFutureCommitmentExceptionRepository(),
          createTestBookableUntilGuard().guard,
        ),
        new CompleteBookingUseCase(
          bookingRepo,
          new InMemoryTenantAdmittedTransaction(),
          new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
        ),
        new MarkBookingNoShowUseCase(bookingRepo, new InMemoryTenantAdmittedTransaction()),
        new CorrectBookingNoShowUseCase(bookingRepo, new InMemoryTenantAdmittedTransaction()),
      );

    controller = buildController(staffCtx);
    customerController = buildController(customerCtx);
  });

  describe('cancelAsAdmin()', () => {
    it('cancels a PENDING booking and returns CANCELLED status', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      const result = await controller.cancelAsAdmin(booking.id, {});
      expect(result.status).toBe(BookingStatus.CANCELLED);
      expect(result.bookingId).toBe(booking.id);
    });

    it('cancels an APPROVED booking scheduled in 1 hour (no window constraint)', async () => {
      const nearFuture = new Date(Date.now() + 60 * 60_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(nearFuture)
        .build();
      await bookingRepo.save(booking);

      const result = await controller.cancelAsAdmin(booking.id, {});
      expect(result.status).toBe(BookingStatus.CANCELLED);
    });

    it('passes optional reason to the use case', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      const result = await controller.cancelAsAdmin(booking.id, { reason: 'Staff unavailable' });
      expect(result.status).toBe(BookingStatus.CANCELLED);
    });

    it('maps BookingNotFoundError to 404', async () => {
      const err = await controller
        .cancelAsAdmin('00000000-0000-4000-8000-000000009999', {})
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });

    it('maps InvalidBookingTransitionError to 422 when booking is COMPLETED', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.COMPLETED)
        .build();
      await bookingRepo.save(booking);

      const err = await controller.cancelAsAdmin(booking.id, {}).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    });

    it('tenant isolation: cannot cancel a booking from tenantB (returns 404)', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_B).build();
      await bookingRepo.save(booking);

      const err = await controller.cancelAsAdmin(booking.id, {}).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });
  });

  describe('rescheduleAsAdmin()', () => {
    it('reschedules an APPROVED booking and returns updated scheduledAt', async () => {
      const futureSlot = new Date(openSlotAt(5, 10));
      const newSlot = new Date(openSlotAt(6, 10));
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(futureSlot)
        .build();
      await bookingRepo.save(booking);

      const result = await controller.rescheduleAsAdmin(booking.id, {
        scheduledAt: newSlot.toISOString(),
      });

      expect(result.status).toBe(BookingStatus.APPROVED);
      expect(result.scheduledAt).toBe(newSlot.toISOString());
    });

    it('maps BookingNotFoundError to 404', async () => {
      const err = await controller
        .rescheduleAsAdmin('00000000-0000-4000-8000-000000009999', {
          scheduledAt: new Date(openSlotAt(5, 10)).toISOString(),
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });
  });

  describe('rescheduleAsCustomer()', () => {
    it('reschedules the caller-owned APPROVED booking outside the reschedule window', async () => {
      const futureSlot = new Date(openSlotAt(5, 10));
      const newSlot = new Date(openSlotAt(6, 10));
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(futureSlot)
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      const result = await customerController.rescheduleAsCustomer(booking.id, {
        scheduledAt: newSlot.toISOString(),
      });

      expect(result.status).toBe(BookingStatus.APPROVED);
      expect(result.scheduledAt).toBe(newSlot.toISOString());
    });

    it('maps BookingForbiddenError to 403 when the booking belongs to another customer', async () => {
      const futureSlot = new Date(openSlotAt(5, 10));
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(futureSlot)
        .withCustomerId('50000000-0000-4000-8000-000000000110')
        .build();
      await bookingRepo.save(booking);

      const err = await customerController
        .rescheduleAsCustomer(booking.id, {
          scheduledAt: new Date(openSlotAt(6, 10)).toISOString(),
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    });

    it('maps RescheduleWindowExpiredError to 422 when inside the 48h default window', async () => {
      const nearFuture = new Date(Date.now() + 24 * 3_600_000);
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(nearFuture)
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      const err = await customerController
        .rescheduleAsCustomer(booking.id, {
          scheduledAt: new Date(Date.now() + 48 * 3_600_000).toISOString(),
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    });
  });

  describe('complete()', () => {
    const LINE_ID = '30000000-0000-4000-8000-000000000110';

    function approvedBookingWithLine() {
      const line = new BookingLineBuilder()
        .withLineId(LINE_ID)
        .withPriceAtBooking(Money.from(100, 'BRL'))
        .build();
      return new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withLines([line])
        .withTotalPrice(Money.from(100, 'BRL'))
        .build();
    }

    it('completes an APPROVED booking and returns 200 shape', async () => {
      const booking = approvedBookingWithLine();
      await bookingRepo.save(booking);

      const result = await controller.complete(booking.id, {
        lines: [{ lineId: LINE_ID, actualPriceCharged: 80 }],
        afterServicePhotoUrls: [],
      });

      expect(result.status).toBe(BookingStatus.COMPLETED);
      expect(result.bookingId).toBe(booking.id);
      expect(result.completedAt).toBeDefined();
      expect(result.totalActualPrice.amount).toBe(80);
    });

    it('maps BookingNotFoundError to 404', async () => {
      const err = await controller
        .complete('00000000-0000-4000-8000-000000009999', {
          lines: [{ lineId: LINE_ID, actualPriceCharged: 100 }],
          afterServicePhotoUrls: [],
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });

    it('maps InvalidBookingTransitionError to 422 when booking is PENDING', async () => {
      const line = new BookingLineBuilder().withLineId(LINE_ID).build();
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.PENDING)
        .withLines([line])
        .build();
      await bookingRepo.save(booking);

      const err = await controller
        .complete(booking.id, {
          lines: [{ lineId: LINE_ID, actualPriceCharged: 100 }],
          afterServicePhotoUrls: [],
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    });

    it('maps CompleteBookingLinesIncompleteError to 400 when a line is missing', async () => {
      const booking = approvedBookingWithLine();
      await bookingRepo.save(booking);

      const err = await controller
        .complete(booking.id, { lines: [], afterServicePhotoUrls: [] })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
    });

    it('tenant isolation: cannot complete a booking from tenantB (returns 404)', async () => {
      const line = new BookingLineBuilder().withLineId(LINE_ID).build();
      const booking = new BookingBuilder()
        .withTenantId(TENANT_B)
        .withStatus(BookingStatus.APPROVED)
        .withLines([line])
        .build();
      await bookingRepo.save(booking);

      const err = await controller
        .complete(booking.id, {
          lines: [{ lineId: LINE_ID, actualPriceCharged: 100 }],
          afterServicePhotoUrls: [],
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });

    it('forwards discountByPoints to the use case (rejected here since the tenant rate is 0)', async () => {
      const booking = approvedBookingWithLine();
      await bookingRepo.save(booking);

      const err = await controller
        .complete(booking.id, {
          lines: [{ lineId: LINE_ID, actualPriceCharged: 100 }],
          afterServicePhotoUrls: [],
          discountByPoints: { pointsUsed: 100, amountDeducted: 10 },
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    });
  });

  describe('markNoShow()', () => {
    const endedApproved = (tenantId = TENANT_A) =>
      new BookingBuilder()
        .withTenantId(tenantId)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(new Date(Date.now() - 2 * 3_600_000))
        .withTotalDurationMins(30);

    it('marks an ended APPROVED booking as NO_SHOW and records the audit row as MANAGER', async () => {
      const booking = endedApproved().build();
      await bookingRepo.save(booking);

      const result = await controller.markNoShow(booking.id, { reason: 'Não atendeu o telefone' });

      expect(result).toEqual({ bookingId: booking.id, status: BookingStatus.NO_SHOW });
      expect(transitionRepo.all()[0]).toMatchObject({
        actorType: 'MANAGER',
        reason: 'Não atendeu o telefone',
      });
    });

    it('maps BookingNotFoundError to 404', async () => {
      const err = await controller
        .markNoShow('00000000-0000-4000-8000-000000009999', {})
        .catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });

    it('tenant isolation: a booking from tenantB returns 404', async () => {
      const booking = endedApproved(TENANT_B).build();
      await bookingRepo.save(booking);

      const err = await controller.markNoShow(booking.id, {}).catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });

    it('maps an already-terminal booking to 409', async () => {
      const booking = endedApproved().withStatus(BookingStatus.COMPLETED).build();
      await bookingRepo.save(booking);

      const err = await controller.markNoShow(booking.id, {}).catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.CONFLICT);
    });

    it('maps an appointment that has not ended to 422', async () => {
      const booking = endedApproved()
        .withScheduledAt(new Date(Date.now() + 3_600_000))
        .build();
      await bookingRepo.save(booking);

      const err = await controller.markNoShow(booking.id, {}).catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    });

    it('maps a PENDING booking to 422', async () => {
      const booking = endedApproved().withStatus(BookingStatus.PENDING).build();
      await bookingRepo.save(booking);

      const err = await controller.markNoShow(booking.id, {}).catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    });

    it('is guarded for STAFF or MANAGER', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        BookingCompletionController.prototype.markNoShow,
      );
      expect(guards).toContain(StaffOrManagerRoleGuard);
    });
  });

  describe('correctNoShow()', () => {
    const body = { correctedStatus: 'COMPLETED' as const, reason: 'Cliente foi atendido.' };

    it('completes a NO_SHOW booking and records the correction row', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.NO_SHOW)
        .build();
      await bookingRepo.save(booking);

      const result = await controller.correctNoShow(booking.id, body);

      expect(result.status).toBe(BookingStatus.COMPLETED);
      expect(transitionRepo.all()[0]).toMatchObject({
        fromStatus: BookingStatus.NO_SHOW,
        toStatus: BookingStatus.COMPLETED,
        reason: body.reason,
      });
    });

    it('maps a booking that is not NO_SHOW to 422', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .build();
      await bookingRepo.save(booking);

      const err = await controller.correctNoShow(booking.id, body).catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    });

    it('tenant isolation: a no-show from tenantB returns 404', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_B)
        .withStatus(BookingStatus.NO_SHOW)
        .build();
      await bookingRepo.save(booking);

      const err = await controller.correctNoShow(booking.id, body).catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });

    it('is guarded for MANAGER only', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        BookingCompletionController.prototype.correctNoShow,
      );
      expect(guards).toContain(ManagerRoleGuard);
      expect(guards).not.toContain(StaffOrManagerRoleGuard);
    });
  });
});
