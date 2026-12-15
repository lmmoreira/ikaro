import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { createTestBookableUntilGuard } from '../../../../test/infrastructure/test-bookable-until-guard';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { InMemoryBookingStaffPort } from '../../../../test/infrastructure/in-memory-booking-staff.port';
import { InMemoryBookingStatusTransitionRepository } from '../../../../test/repositories/booking/in-memory-booking-status-transition.repository';
import { HttpException, HttpStatus } from '@nestjs/common';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryServiceIntakeSchemaRepository } from '../../../../test/repositories/booking/in-memory-service-intake-schema.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryBookingCustomerPort } from '../../../../test/infrastructure/in-memory-booking-customer.port';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryFutureCommitmentExceptionRepository } from '../../../../test/repositories/booking/in-memory-future-commitment-exception.repository';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import {
  BookingBuilder,
  ResourceBuilder,
  ServiceBuilder,
} from '../../../../test/builders/booking/index';
import { RequestContextBuilder } from '../../../../test/factories/request-context.factory';
import { TenantSettings } from '../../../platform/domain/value-objects/tenant-settings.vo';
import { openSlot } from '../../../../test/utils/date-helpers';
import { AvailabilityService } from '../../domain/services/availability.service';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { BookingController } from './booking.controller';
import { RequestBookingUseCase } from '../../application/use-cases/request-booking.use-case';
import { RequestAuthenticatedBookingUseCase } from '../../application/use-cases/request-authenticated-booking.use-case';
import { CreateBookingByStaffUseCase } from '../../application/use-cases/create-booking-by-staff.use-case';
import { ListBookingsUseCase } from '../../application/use-cases/list-bookings.use-case';
import { GetBookingByIdUseCase } from '../../application/use-cases/get-booking-by-id.use-case';
import { BookingSlotConflictService } from '../../application/services/booking-slot-conflict.service';
import { BookingQuoteService } from '../../application/services/booking-quote.service';
import { BookingIntakeValidationService } from '../../application/services/booking-intake-validation.service';
import { PhotoExistenceService } from '../../application/services/photo-existence.service';
import { BookingStatus } from '../../domain/booking.aggregate';
import { IBookingCustomerPort } from '../../application/ports/booking-customer.port';
import { InMemoryTenantStorageOperationRepository } from '../../../../test/repositories/shared/in-memory-tenant-storage-operation.repository';

const TENANT_A = '10000000-0000-4000-8000-000000000110';
const CUSTOMER_ID = '20000000-0000-4000-8000-000000000110';
const STAFF_ID = '20000000-0000-4000-8000-000000000112';
const CORRELATION_ID = 'corr-booking-ctrl-test';

describe('BookingController', () => {
  let controller: BookingController;
  let customerController: BookingController;
  let buildCustomerController: (
    ctx: ConstructorParameters<typeof BookingController>[0],
  ) => BookingController;
  let serviceRepo: InMemoryServiceRepository;
  let resourceRepo: InMemoryResourceRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let intakeSchemaRepo: InMemoryServiceIntakeSchemaRepository;
  let bookingRepo: InMemoryBookingRepository;
  let storageService: InMemoryStorageService;
  let serviceId: string;

  beforeEach(async () => {
    serviceRepo = new InMemoryServiceRepository();
    resourceRepo = new InMemoryResourceRepository();
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    intakeSchemaRepo = new InMemoryServiceIntakeSchemaRepository();
    bookingRepo = new InMemoryBookingRepository();
    storageService = new InMemoryStorageService();
    const staffCtx = new RequestContextBuilder()
      .withTenantId(TENANT_A)
      .withCorrelationId(CORRELATION_ID)
      .withActorId(STAFF_ID)
      .withActorType('STAFF')
      .withActorRole('MANAGER')
      .build();
    const customerCtx = new RequestContextBuilder()
      .withTenantId(TENANT_A)
      .withCorrelationId(CORRELATION_ID)
      .withActorId(CUSTOMER_ID)
      .withActorType('CUSTOMER')
      .withActorRole('CUSTOMER')
      .build();
    const customerProfilePort = new InMemoryBookingCustomerPort();
    customerProfilePort.setProfile(CUSTOMER_ID, {
      email: 'cliente@example.com',
      name: 'Maria Silva',
      phone: '+5531988888888',
      defaultAddress: null,
    });

    const makeUseCases = (repo: InMemoryBookingRepository) => ({
      requestBooking: new RequestBookingUseCase(
        serviceRepo,
        resourceRepo,
        occupancyRepo,
        intakeSchemaRepo,
        new AvailabilityService(),
        new InMemoryScheduleClosureRepository(),
        new InMemoryScheduleOpeningRepository(),
        new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
        new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
        new BookingQuoteService(),
        new BookingIntakeValidationService(intakeSchemaRepo),
        repo,
        new InMemoryTenantAdmittedTransaction(),
        createTestBookableUntilGuard().guard,
      ),
      createBookingByStaff: makeStaffUseCase(customerProfilePort, repo),
      requestAuthenticatedBooking: new RequestAuthenticatedBookingUseCase(
        customerProfilePort,
        serviceRepo,
        resourceRepo,
        occupancyRepo,
        intakeSchemaRepo,
        new AvailabilityService(),
        new InMemoryScheduleClosureRepository(),
        new InMemoryScheduleOpeningRepository(),
        new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
        new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
        new BookingQuoteService(),
        new BookingIntakeValidationService(intakeSchemaRepo),
        repo,
        new InMemoryTenantAdmittedTransaction(),
        createTestBookableUntilGuard().guard,
      ),
      listBookings: new ListBookingsUseCase(
        repo,
        new InMemoryFutureCommitmentExceptionRepository(),
        new InMemoryServiceRepository(),
      ),
      getBooking: new GetBookingByIdUseCase(
        repo,
        storageService,
        new InMemoryServiceRepository(),
        new InMemoryResourceOccupancyRepository(),
        new InMemoryTenantAdmittedTransaction(),
        new InMemoryBookingStatusTransitionRepository(),
        new InMemoryBookingStaffPort(),
        new InMemoryFutureCommitmentExceptionRepository(),
        new InMemoryServiceIntakeSchemaRepository(),
        new InMemoryTenantAccessPort(),
      ),
    });

    const uc = makeUseCases(bookingRepo);
    controller = new BookingController(
      staffCtx,
      uc.requestBooking,
      uc.requestAuthenticatedBooking,
      uc.createBookingByStaff,
      uc.listBookings,
      uc.getBooking,
    );
    const ucC = makeUseCases(bookingRepo);
    buildCustomerController = (ctx) =>
      new BookingController(
        ctx,
        ucC.requestBooking,
        ucC.requestAuthenticatedBooking,
        ucC.createBookingByStaff,
        ucC.listBookings,
        ucC.getBooking,
      );
    customerController = buildCustomerController(customerCtx);
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await serviceRepo.save(service);
    serviceId = service.id;
    // M22-S03: a service with zero resourceRequirements (every fixture here by default) falls
    // back to the tenant's LOCATION resource during write-path resolution.
    await resourceRepo.save(
      new ResourceBuilder().withTenantId(TENANT_A).withType(ResourceType.LOCATION).build(),
    );
  });

  const makeStaffUseCase = (port: IBookingCustomerPort, repo: InMemoryBookingRepository) =>
    new CreateBookingByStaffUseCase(
      port,
      serviceRepo,
      resourceRepo,
      occupancyRepo,
      intakeSchemaRepo,
      new AvailabilityService(),
      new InMemoryScheduleClosureRepository(),
      new InMemoryScheduleOpeningRepository(),
      new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
      new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
      new BookingQuoteService(),
      new BookingIntakeValidationService(intakeSchemaRepo),
      repo,
      new InMemoryTenantAdmittedTransaction(),
      createTestBookableUntilGuard().guard,
    );

  const validBody = () => ({
    contactEmail: 'guest@example.com',
    contactName: 'João Silva',
    contactPhone: '+5531999999999',
    scheduledAt: openSlot(1),
    serviceIds: [serviceId],
  });

  describe('create()', () => {
    it('returns 201 with bookingId and PENDING status', async () => {
      const result = await controller.create(validBody());
      expect(result.bookingId).toBeDefined();
      expect(result.status).toBe('PENDING');
      expect(result.lines).toHaveLength(1);
    });

    it("hands the tenant's business hours from the request settings to the use case", async () => {
      const execute = jest.spyOn(RequestBookingUseCase.prototype, 'execute');
      try {
        await controller.create(validBody());
        expect(execute.mock.calls[0][0].businessHours).toEqual(
          expect.objectContaining({ timezone: 'America/Sao_Paulo' }),
        );
      } finally {
        execute.mockRestore();
      }
    });

    it('maps BookingSlotUnavailableError to 409', async () => {
      const location = new ResourceBuilder().withTenantId(TENANT_A).build();
      await resourceRepo.save(location);
      const locationService = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withResourceRequirements([
          ResourceRequirement.create({
            type: location.type,
            selectionMode: 'NONE',
            resourcePoolIds: [location.id],
            requiredQuantity: 1,
          }),
        ])
        .build();
      await serviceRepo.save(locationService);
      const conflictAt = new Date(openSlot(1));
      occupancyRepo.seed(TENANT_A, 'other-line-id', {
        resourceId: location.id,
        resourceType: location.type,
        resourceName: location.name,
        legIndex: null,
        quantityPosition: null,
        selectionMode: 'NONE' as const,
        isBundleMember: false,
        gapMinutes: null,
        gapSource: null,
        startsAt: conflictAt,
        endsAt: new Date(conflictAt.getTime() + 30 * 60_000),
      });
      const ctx = new RequestContextBuilder()
        .withTenantId(TENANT_A)
        .withCorrelationId(CORRELATION_ID)
        .build();
      const repoB = new InMemoryBookingRepository();
      const ctrl = new BookingController(
        ctx,
        new RequestBookingUseCase(
          serviceRepo,
          resourceRepo,
          occupancyRepo,
          intakeSchemaRepo,
          new AvailabilityService(),
          new InMemoryScheduleClosureRepository(),
          new InMemoryScheduleOpeningRepository(),
          new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
          new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
          new BookingQuoteService(),
          new BookingIntakeValidationService(intakeSchemaRepo),
          repoB,
          new InMemoryTenantAdmittedTransaction(),
          createTestBookableUntilGuard().guard,
        ),
        new RequestAuthenticatedBookingUseCase(
          new InMemoryBookingCustomerPort(),
          serviceRepo,
          resourceRepo,
          occupancyRepo,
          intakeSchemaRepo,
          new AvailabilityService(),
          new InMemoryScheduleClosureRepository(),
          new InMemoryScheduleOpeningRepository(),
          new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
          new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
          new BookingQuoteService(),
          new BookingIntakeValidationService(intakeSchemaRepo),
          repoB,
          new InMemoryTenantAdmittedTransaction(),
          createTestBookableUntilGuard().guard,
        ),
        makeStaffUseCase(new InMemoryBookingCustomerPort(), repoB),
        new ListBookingsUseCase(
          repoB,
          new InMemoryFutureCommitmentExceptionRepository(),
          new InMemoryServiceRepository(),
        ),
        new GetBookingByIdUseCase(
          repoB,
          storageService,
          new InMemoryServiceRepository(),
          new InMemoryResourceOccupancyRepository(),
          new InMemoryTenantAdmittedTransaction(),
          new InMemoryBookingStatusTransitionRepository(),
          new InMemoryBookingStaffPort(),
          new InMemoryFutureCommitmentExceptionRepository(),
          new InMemoryServiceIntakeSchemaRepository(),
          new InMemoryTenantAccessPort(),
        ),
      );
      const err = await ctrl
        .create({ ...validBody(), serviceIds: [locationService.id] })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.CONFLICT);
    });

    it('maps BookingServiceNotInTenantError to 400', async () => {
      const err = await controller
        .create({ ...validBody(), serviceIds: ['00000000-0000-4000-8000-000000009999'] })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
    });
  });

  // TD65: the tenant default reaches both request use cases from the request context's settings.
  // The real use cases run, so the resulting status proves the value was forwarded.
  describe.each([
    [true, 'APPROVED'],
    [false, 'PENDING'],
  ])('tenant autoApproveEnabled = %s', (autoApproveEnabled, expectedStatus) => {
    let forwarding: BookingController;

    beforeEach(() => {
      const defaults = TenantSettings.default().toJSON();
      forwarding = buildCustomerController(
        new RequestContextBuilder()
          .withTenantId(TENANT_A)
          .withCorrelationId(CORRELATION_ID)
          .withActorId(CUSTOMER_ID)
          .withActorType('CUSTOMER')
          .withActorRole('CUSTOMER')
          .withSettings({ ...defaults, booking: { ...defaults.booking, autoApproveEnabled } })
          .build(),
      );
    });

    it(`books a guest request ${expectedStatus}`, async () => {
      const result = await forwarding.create({
        contactEmail: 'guest@example.com',
        contactName: 'João Silva',
        contactPhone: '+5531999999999',
        scheduledAt: openSlot(1),
        serviceIds: [serviceId],
      });

      expect(result.status).toBe(expectedStatus);
    });

    it(`books an authenticated request ${expectedStatus}`, async () => {
      const result = await forwarding.createAuthenticated({
        scheduledAt: openSlot(1),
        serviceIds: [serviceId],
      });

      expect(result.status).toBe(expectedStatus);
    });
  });

  describe('createAuthenticated()', () => {
    const authBody = () => ({
      scheduledAt: openSlot(1),
      serviceIds: [serviceId],
    });

    it('creates a CUSTOMER booking and returns 201 shape', async () => {
      const result = await customerController.createAuthenticated(authBody());
      expect(result.bookingId).toBeDefined();
      expect(result.status).toBe('PENDING');
      expect(result.lines).toHaveLength(1);
    });

    it('maps CustomerPhoneNotSetError to 422', async () => {
      const { CustomerPhoneNotSetError } = await import('../../domain/errors/booking-domain.error');
      const noPhonePort = new InMemoryBookingCustomerPort();
      noPhonePort.setProfile(CUSTOMER_ID, {
        email: 'nophone@example.com',
        name: 'Sem Telefone',
        phone: null,
        defaultAddress: null,
      });
      const ctx = new RequestContextBuilder()
        .withTenantId(TENANT_A)
        .withCorrelationId(CORRELATION_ID)
        .withActorId(CUSTOMER_ID)
        .withActorType('CUSTOMER')
        .build();
      const repoC = new InMemoryBookingRepository();
      const ctrl = new BookingController(
        ctx,
        new RequestBookingUseCase(
          serviceRepo,
          resourceRepo,
          occupancyRepo,
          intakeSchemaRepo,
          new AvailabilityService(),
          new InMemoryScheduleClosureRepository(),
          new InMemoryScheduleOpeningRepository(),
          new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
          new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
          new BookingQuoteService(),
          new BookingIntakeValidationService(intakeSchemaRepo),
          repoC,
          new InMemoryTenantAdmittedTransaction(),
          createTestBookableUntilGuard().guard,
        ),
        new RequestAuthenticatedBookingUseCase(
          noPhonePort,
          serviceRepo,
          resourceRepo,
          occupancyRepo,
          intakeSchemaRepo,
          new AvailabilityService(),
          new InMemoryScheduleClosureRepository(),
          new InMemoryScheduleOpeningRepository(),
          new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
          new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
          new BookingQuoteService(),
          new BookingIntakeValidationService(intakeSchemaRepo),
          repoC,
          new InMemoryTenantAdmittedTransaction(),
          createTestBookableUntilGuard().guard,
        ),
        makeStaffUseCase(noPhonePort, repoC),
        new ListBookingsUseCase(
          repoC,
          new InMemoryFutureCommitmentExceptionRepository(),
          new InMemoryServiceRepository(),
        ),
        new GetBookingByIdUseCase(
          repoC,
          storageService,
          new InMemoryServiceRepository(),
          new InMemoryResourceOccupancyRepository(),
          new InMemoryTenantAdmittedTransaction(),
          new InMemoryBookingStatusTransitionRepository(),
          new InMemoryBookingStaffPort(),
          new InMemoryFutureCommitmentExceptionRepository(),
          new InMemoryServiceIntakeSchemaRepository(),
          new InMemoryTenantAccessPort(),
        ),
      );
      const err = await ctrl.createAuthenticated(authBody()).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(err).not.toBeInstanceOf(CustomerPhoneNotSetError);
    });
  });

  describe('createByStaff()', () => {
    it('creates an APPROVED booking for a customer, recording the acting staff member', async () => {
      const result = await controller.createByStaff({
        customerId: CUSTOMER_ID,
        scheduledAt: openSlot(1),
        serviceIds: [serviceId],
      });

      expect(result.status).toBe('APPROVED');
      const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
      expect(saved?.createdByStaffId).toBe(STAFF_ID);
      expect(saved?.approvedBy).toBe(STAFF_ID);
      expect(saved?.type).toBe('CUSTOMER');
    });

    it('creates an APPROVED guest booking from the contact trio', async () => {
      const result = await controller.createByStaff({
        contactName: 'Pessoa Nova',
        contactPhone: '+5531977777777',
        contactEmail: 'nova@example.com',
        scheduledAt: new Date(new Date(openSlot(1)).getTime() + 2 * 3_600_000).toISOString(),
        serviceIds: [serviceId],
      });

      const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
      expect(saved?.type).toBe('GUEST');
      expect(saved?.customerId).toBeNull();
      expect(saved?.status).toBe(BookingStatus.APPROVED);
    });

    it('maps an unknown customer to 404', async () => {
      const err = await controller
        .createByStaff({
          customerId: '00000000-0000-4000-8000-000000009998',
          scheduledAt: openSlot(1),
          serviceIds: [serviceId],
        })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });
  });

  describe('list()', () => {
    it('returns paginated result with items and pagination metadata', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      const result = await controller.list({ limit: 25, offset: 0 });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].id).toBe(booking.id);
      expect(result.pagination.total).toBe(1);
      expect(result.pagination.hasMore).toBe(false);
    });

    it('returns empty list when no bookings exist', async () => {
      const result = await controller.list({ limit: 25, offset: 0 });
      expect(result.items).toHaveLength(0);
      expect(result.pagination.total).toBe(0);
    });

    it("interprets a date-key range in the tenant's timezone from RequestContext", async () => {
      // 2026-08-17T01:00:00Z is Sunday 22:00 in America/Sao_Paulo (the default tenant zone) — still
      // local 2026-08-16, though already 2026-08-17 in UTC.
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withScheduledAt(new Date('2026-08-17T01:00:00.000Z'))
        .build();
      await bookingRepo.save(booking);

      const sunday = await controller.list({
        from: '2026-08-16',
        to: '2026-08-16',
        limit: 25,
        offset: 0,
      });
      const monday = await controller.list({
        from: '2026-08-17',
        to: '2026-08-17',
        limit: 25,
        offset: 0,
      });

      expect(sunday.items.map((i) => i.id)).toEqual([booking.id]);
      expect(monday.items).toHaveLength(0);
    });
  });

  describe('getOne()', () => {
    it('returns booking detail for existing booking', async () => {
      const booking = new BookingBuilder().withTenantId(TENANT_A).build();
      await bookingRepo.save(booking);

      const result = await controller.getOne(booking.id);

      expect(result.id).toBe(booking.id);
      expect(result.contactEmail).toBe(booking.contactEmail.address);
      expect(result.lines).toHaveLength(1);
    });

    it('asks for the status history on a staff read and not on a customer read (M23-S27)', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);

      const staffResult = await controller.getOne(booking.id);
      const customerResult = await customerController.getOne(booking.id);

      expect(staffResult.statusHistory).toEqual([]);
      expect(customerResult.statusHistory).toBeNull();
    });

    it('asks for the full detail on staff and customer reads, and for actor names on a staff read only (M23-S47)', async () => {
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withCustomerId(CUSTOMER_ID)
        .build();
      await bookingRepo.save(booking);
      const execute = jest.spyOn(GetBookingByIdUseCase.prototype, 'execute');

      try {
        await controller.getOne(booking.id);
        await customerController.getOne(booking.id);

        expect(execute.mock.calls[0][0]).toMatchObject({
          includeDetailExtras: true,
          includeActorNames: true,
        });
        expect(execute.mock.calls[1][0]).toMatchObject({
          includeDetailExtras: true,
          includeActorNames: false,
        });
      } finally {
        execute.mockRestore();
      }
    });

    it('maps BookingNotFoundError to 404', async () => {
      const err = await controller
        .getOne('00000000-0000-4000-8000-000000009999')
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    });

    it('sets cancellableUntil from the tenant cancellationWindowHours setting for APPROVED bookings', async () => {
      const scheduledAt = new Date('2026-08-10T14:00:00.000Z');
      const booking = new BookingBuilder()
        .withTenantId(TENANT_A)
        .withStatus(BookingStatus.APPROVED)
        .withScheduledAt(scheduledAt)
        .build();
      await bookingRepo.save(booking);

      const result = await controller.getOne(booking.id);

      expect(result.cancellableUntil).toBe(
        new Date(scheduledAt.getTime() - 48 * 60 * 60 * 1000).toISOString(),
      );
    });
  });
});
