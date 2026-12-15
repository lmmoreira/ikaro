import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { addDaysUTC, utcDateToLocalDate } from '../../../../shared/utils/calendar-date';
import { createTestBookableUntilGuard } from '../../../../test/infrastructure/test-bookable-until-guard';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryServiceIntakeSchemaRepository } from '../../../../test/repositories/booking/in-memory-service-intake-schema.repository';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { AvailabilityService } from '../../domain/services/availability.service';
import { ResourceType } from '../../domain/resource.types';
import { BookingSlotConflictService } from '../services/booking-slot-conflict.service';
import { BookingQuoteService } from '../services/booking-quote.service';
import { BookingIntakeValidationService } from '../services/booking-intake-validation.service';
import { PhotoExistenceService } from '../services/photo-existence.service';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ServiceBookingIntakeSchema } from '../../domain/service-booking-intake-schema';
import { ResourceBuilder, ServiceBuilder } from '../../../../test/builders/booking/index';
import { testAddress, testAddressProps } from '../../../../test/utils/address-helpers';
import {
  futureDate,
  nextWeekday,
  openDate,
  openSlot,
  pastDate,
} from '../../../../test/utils/date-helpers';
import { DEFAULT_TEST_BUSINESS_HOURS } from '../../../../test/utils/business-hours-fixtures';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { AddressErrorCode } from '@ikaro/types';
import {
  BookingAddressValidationError,
  BookingDurationOutOfRangeError,
  BookingIntakeAnswerMissingError,
  BookingInvalidMultipleVariableServicesError,
  BookingPhotoNotUploadedError,
  BookingServiceConcurrentModificationError,
  BookingServiceSessionNotBookableError,
  BookingOutsideBusinessHoursError,
  BookingSlotClosedError,
  BookingSlotUnavailableError,
  BookingScheduledInPastError,
  BookingTooFarAheadError,
  BookingTooSoonError,
} from '../../domain/errors/booking-domain.error';
import { BookingStatus } from '../../domain/booking.aggregate';
import { RequestBookingUseCase } from './request-booking.use-case';
import { InMemoryTenantStorageOperationRepository } from '../../../../test/repositories/shared/in-memory-tenant-storage-operation.repository';

const TENANT_A = '10000000-0000-4000-8000-000000000100';
const CORRELATION_ID = 'corr-request-booking-test';

const scheduledAt = openSlot(1);

describe('RequestBookingUseCase', () => {
  let serviceRepo: InMemoryServiceRepository;
  let resourceRepo: InMemoryResourceRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let intakeSchemaRepo: InMemoryServiceIntakeSchemaRepository;
  let bookingRepo: InMemoryBookingRepository;
  let eventBus: InMemoryEventBus;
  let storageService: InMemoryStorageService;
  let closureRepo: InMemoryScheduleClosureRepository;
  let openingRepo: InMemoryScheduleOpeningRepository;
  let useCase: RequestBookingUseCase;
  let guardParts: ReturnType<typeof createTestBookableUntilGuard>;
  let serviceId: string;

  beforeEach(async () => {
    serviceRepo = new InMemoryServiceRepository();
    resourceRepo = new InMemoryResourceRepository();
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    intakeSchemaRepo = new InMemoryServiceIntakeSchemaRepository();
    eventBus = new InMemoryEventBus();
    bookingRepo = new InMemoryBookingRepository(eventBus);
    storageService = new InMemoryStorageService();
    const txManager = new InMemoryTransactionManager();
    guardParts = createTestBookableUntilGuard();
    closureRepo = new InMemoryScheduleClosureRepository();
    openingRepo = new InMemoryScheduleOpeningRepository();
    useCase = new RequestBookingUseCase(
      serviceRepo,
      resourceRepo,
      occupancyRepo,
      intakeSchemaRepo,
      new AvailabilityService(),
      closureRepo,
      openingRepo,
      new BookingSlotConflictService(occupancyRepo, new InMemoryTenantLock()),
      new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
      new BookingQuoteService(),
      new BookingIntakeValidationService(intakeSchemaRepo),
      bookingRepo,
      new InMemoryTenantAdmittedTransaction(txManager),
      guardParts.guard,
    );
    const service = new ServiceBuilder().withTenantId(TENANT_A).withName('Lavagem Simples').build();
    await serviceRepo.save(service);
    serviceId = service.id;
    // M22-S03: a service with zero resourceRequirements (every fixture here by default) falls
    // back to the tenant's LOCATION resource during write-path resolution.
    await resourceRepo.save(
      new ResourceBuilder().withTenantId(TENANT_A).withType(ResourceType.LOCATION).build(),
    );
  });

  const baseInput = () => ({
    contactEmail: 'joao@example.com',
    contactName: 'João Silva',
    contactPhone: '+5531999999999',
    scheduledAt,
    serviceIds: [serviceId],
    beforeServicePhotoUrls: undefined as string[] | undefined,
    contactAddress: undefined,
    pickupAddress: undefined,
    tenantId: TENANT_A,
    correlationId: CORRELATION_ID,
    countryCode: 'BR',
    timezone: 'America/Sao_Paulo',
    businessHours: DEFAULT_TEST_BUSINESS_HOURS,
    tenantServiceBufferMinutes: 60,
    tenantAutoApproveEnabled: false,
    tenantBookingWindow: { minBookingAdvanceHours: 0, maxBookingAdvanceDays: 90 },
  });

  it('creates a PENDING guest booking and saves it', async () => {
    const result = await useCase.execute(baseInput());

    expect(result.status).toBe(BookingStatus.PENDING);
    expect(result.bookingId).toBeDefined();
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].serviceId).toBe(serviceId);
    expect(result.pickupAddress).toBeNull();

    const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
    expect(saved).not.toBeNull();
    expect(saved!.type).toBe('GUEST');
    expect(saved!.customerId).toBeNull();
  });

  it('locks every referenced service (lockBookingModels) before saving the booking, closing the bookingModel/first-booking race', async () => {
    const lockBookingModelsSpy = jest.spyOn(serviceRepo, 'lockBookingModels');

    await useCase.execute(baseInput());

    expect(lockBookingModelsSpy).toHaveBeenCalledWith([serviceId], TENANT_A);
  });

  it('rejects the booking when the locked service state no longer matches the pre-transaction snapshot (concurrent modification)', async () => {
    jest
      .spyOn(serviceRepo, 'lockBookingModels')
      .mockResolvedValueOnce(new Map([[serviceId, 'SESSION']]));

    await expect(useCase.execute(baseInput())).rejects.toThrow(
      BookingServiceConcurrentModificationError,
    );
  });

  it('publishes BookingRequested event after commit', async () => {
    await useCase.execute(baseInput());
    expect(eventBus.published).toHaveLength(1);
    expect(eventBus.published[0].eventName).toBe('BookingRequested');
    expect((eventBus.published[0] as { tenantId: string }).tenantId).toBe(TENANT_A);
  });

  it('promotes beforeServicePhotoUrls from tmp/ to the permanent booking path', async () => {
    const tmpPath = `tmp/${TENANT_A}/upload-1/photo1.jpg`;
    storageService.markAsUploaded(tmpPath);

    const result = await useCase.execute({
      ...baseInput(),
      beforeServicePhotoUrls: [tmpPath],
    });
    const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
    expect(saved!.beforeServicePhotoUrls).toEqual([
      `tenants/${TENANT_A}/bookings/${result.bookingId}/upload-1/photo1.jpg`,
    ]);
    expect(storageService.copiedPaths).toEqual([
      {
        sourcePath: tmpPath,
        destinationPath: `tenants/${TENANT_A}/bookings/${result.bookingId}/upload-1/photo1.jpg`,
        destinationBucket: 'private',
      },
    ]);
    expect(storageService.deletedPaths).toEqual([tmpPath]);
  });

  it('throws BookingPhotoNotUploadedError when a photo path does not exist in storage', async () => {
    await expect(
      useCase.execute({
        ...baseInput(),
        beforeServicePhotoUrls: [`tmp/${TENANT_A}/upload-1/missing.jpg`],
      }),
    ).rejects.toBeInstanceOf(BookingPhotoNotUploadedError);
  });

  it('stores optional contactAddress when provided', async () => {
    const addr = {
      street: 'Rua A',
      number: '1',
      neighborhood: 'Centro',
      city: 'BH',
      state: 'MG',
      zipCode: '30100000',
    };
    const result = await useCase.execute({ ...baseInput(), contactAddress: addr });
    const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
    expect(saved!.contactAddress).not.toBeNull();
    expect(saved!.contactAddress!.city).toBe('BH');
  });

  it('translates an invalid contactAddress into BookingAddressValidationError with field=contactAddress', async () => {
    const err = await useCase
      .execute({ ...baseInput(), contactAddress: testAddressProps({ zipCode: '123' }) })
      .catch((e) => e);
    expect(err).toBeInstanceOf(BookingAddressValidationError);
    expect((err as BookingAddressValidationError).field).toBe('contactAddress');
    expect((err as BookingAddressValidationError).code).toBe(AddressErrorCode.POSTAL_CODE_INVALID);
  });

  it('translates an invalid pickupAddress into BookingAddressValidationError with field=pickupAddress', async () => {
    const pickupSvc = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withRequiresPickupAddress(true)
      .build();
    await serviceRepo.save(pickupSvc);

    const err = await useCase
      .execute({
        ...baseInput(),
        serviceIds: [pickupSvc.id],
        pickupAddress: testAddressProps({ zipCode: '123' }),
      })
      .catch((e) => e);
    expect(err).toBeInstanceOf(BookingAddressValidationError);
    expect((err as BookingAddressValidationError).field).toBe('pickupAddress');
    expect((err as BookingAddressValidationError).code).toBe(AddressErrorCode.POSTAL_CODE_INVALID);
  });

  it('stores optional notes when provided', async () => {
    const result = await useCase.execute({ ...baseInput(), notes: 'Carro está sujo de lama' });
    const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
    expect(saved!.notes).toBe('Carro está sujo de lama');
  });

  it('defaults notes to null when not provided', async () => {
    const result = await useCase.execute(baseInput());
    const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
    expect(saved!.notes).toBeNull();
  });

  it('stores pickupAddress and returns it in result', async () => {
    const pickupSvc = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withRequiresPickupAddress(true)
      .build();
    await serviceRepo.save(pickupSvc);
    const addr = testAddress();
    const result = await useCase.execute({
      ...baseInput(),
      serviceIds: [pickupSvc.id],
      pickupAddress: {
        street: addr.street,
        number: addr.number,
        neighborhood: addr.neighborhood,
        city: addr.city,
        state: addr.state,
        zipCode: addr.zipCode,
      },
    });
    expect(result.pickupAddress).not.toBeNull();
    expect(result.pickupAddress!.city).toBe(addr.city);
  });

  it('throws BookingSlotUnavailableError when approved booking overlaps the slot', async () => {
    const location = new ResourceBuilder()
      .withTenantId(TENANT_A)
      .withType(ResourceType.LOCATION)
      .build();
    await resourceRepo.save(location);
    const locationService = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withResourceRequirements([
        ResourceRequirement.create({
          type: ResourceType.LOCATION,
          selectionMode: 'NONE',
          resourcePoolIds: [location.id],
          requiredQuantity: 1,
        }),
      ])
      .build();
    await serviceRepo.save(locationService);
    occupancyRepo.seed(TENANT_A, 'other-line-id', {
      resourceId: location.id,
      resourceType: ResourceType.LOCATION,
      resourceName: location.name,
      legIndex: null,
      quantityPosition: null,
      selectionMode: 'NONE' as const,
      isBundleMember: false,
      gapMinutes: null,
      gapSource: null,
      startsAt: new Date(scheduledAt),
      endsAt: new Date(new Date(scheduledAt).getTime() + 30 * 60_000),
    });

    await expect(
      useCase.execute({ ...baseInput(), serviceIds: [locationService.id] }),
    ).rejects.toBeInstanceOf(BookingSlotUnavailableError);
  });

  it('throws BookingServiceNotInTenantError when a serviceId is not found', async () => {
    const { BookingServiceNotInTenantError } =
      await import('../../domain/errors/booking-domain.error');
    await expect(
      useCase.execute({ ...baseInput(), serviceIds: ['00000000-0000-4000-8000-000000009999'] }),
    ).rejects.toBeInstanceOf(BookingServiceNotInTenantError);
  });

  it('throws BookingServiceNotActiveError when a service is deactivated', async () => {
    const { BookingServiceNotActiveError } =
      await import('../../domain/errors/booking-domain.error');
    const inactive = new ServiceBuilder().withTenantId(TENANT_A).build();
    inactive.deactivate();
    await serviceRepo.save(inactive);
    await expect(
      useCase.execute({ ...baseInput(), serviceIds: [inactive.id] }),
    ).rejects.toBeInstanceOf(BookingServiceNotActiveError);
  });

  it('throws BookingServiceSessionNotBookableError when the service is a SESSION service', async () => {
    const sessionService = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withBookingModel('SESSION')
      .withResourceRequirements([])
      .withBufferAfterMinutes(null)
      .withClassResourceSlots([])
      .build();
    await serviceRepo.save(sessionService);
    await expect(
      useCase.execute({ ...baseInput(), serviceIds: [sessionService.id] }),
    ).rejects.toBeInstanceOf(BookingServiceSessionNotBookableError);
  });

  it('builds lines preserving order — including duplicates', async () => {
    const result = await useCase.execute({
      ...baseInput(),
      serviceIds: [serviceId, serviceId],
    });
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0].serviceId).toBe(serviceId);
    expect(result.lines[1].serviceId).toBe(serviceId);
  });

  it('result totalPrice equals sum of priceAtBooking across lines', async () => {
    const result = await useCase.execute({
      ...baseInput(),
      serviceIds: [serviceId, serviceId],
    });
    const sum = result.lines.reduce((acc, l) => acc + l.priceAtBooking.amount, 0);
    expect(result.totalPrice.amount).toBe(sum);
  });

  it('logs "Booking requested" with tenantId, bookingId, and bookingType', async () => {
    const logSpy = jest.spyOn(AppLogger.prototype, 'log').mockImplementation();

    const result = await useCase.execute(baseInput());

    expect(logSpy).toHaveBeenCalledWith('Booking requested', {
      tenantId: TENANT_A,
      bookingId: result.bookingId,
      bookingType: 'GUEST',
    });
  });

  describe('M23-S02 — variable duration + intake', () => {
    async function saveVariableDurationService(): Promise<string> {
      const service = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy({
          durationPolicy: 'CUSTOMER_SELECTED',
          durationMinMinutes: 60,
          durationMaxMinutes: 240,
          durationIncrementMinutes: 30,
          pricingPolicy: 'PER_TIME_INCREMENT',
          pricingIncrementMinutes: 60,
          pricePerIncrementAmount: 50,
          minimumChargeAmount: null,
        })
        .build();
      await serviceRepo.save(service);
      return service.id;
    }

    async function saveIntakeBearingService(): Promise<string> {
      const service = new ServiceBuilder().withTenantId(TENANT_A).build();
      await serviceRepo.save(service);
      const schema = ServiceBookingIntakeSchema.publish({
        tenantId: TENANT_A,
        serviceId: service.id,
        previousVersion: 0,
        questions: [
          { fieldKey: 'vehiclePlate', label: 'Placa', type: 'FREE_TEXT', required: true },
        ],
        consentText: 'Aceito os termos',
        requiresNamedAttendees: false,
        participantCountRequired: false,
      });
      await intakeSchemaRepo.publish(schema);
      return service.id;
    }

    it('persists the customer-selected duration and computed quote on the line', async () => {
      const variableServiceId = await saveVariableDurationService();

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [variableServiceId],
        durationMinutes: 90,
      });

      expect(result.lines[0].durationMinsAtBooking).toBe(90);
      // 90 minutes / 60-minute pricing increment -> rounds up to 2 increments * 50 = 100
      expect(result.lines[0].priceAtBooking.amount).toBe(100);
    });

    it('throws BookingDurationOutOfRangeError when durationMinutes is omitted for a CUSTOMER_SELECTED service', async () => {
      const variableServiceId = await saveVariableDurationService();

      await expect(
        useCase.execute({ ...baseInput(), serviceIds: [variableServiceId] }),
      ).rejects.toBeInstanceOf(BookingDurationOutOfRangeError);
    });

    it('snapshots intake answers, consent, and version on the booking', async () => {
      const intakeServiceId = await saveIntakeBearingService();

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [intakeServiceId],
        intakeAnswers: { vehiclePlate: 'ABC1D23' },
        consentAccepted: true,
      });

      const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
      expect(saved!.intake).toEqual({
        intakeSchemaVersion: 1,
        intakeAnswers: { vehiclePlate: 'ABC1D23' },
        consentAcceptedAt: expect.any(Date),
        consentVersion: 1,
      });
    });

    it('throws BookingIntakeAnswerMissingError when a required intake answer is missing', async () => {
      const intakeServiceId = await saveIntakeBearingService();

      await expect(
        useCase.execute({
          ...baseInput(),
          serviceIds: [intakeServiceId],
          intakeAnswers: {},
          consentAccepted: true,
        }),
      ).rejects.toBeInstanceOf(BookingIntakeAnswerMissingError);
    });

    it('ignores intakeAnswers/attendees submitted for a service with no active intake schema', async () => {
      const result = await useCase.execute({
        ...baseInput(),
        intakeAnswers: { anything: 'x' },
        consentAccepted: true,
      });

      const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
      expect(saved!.intake).toBeNull();
    });

    it('throws BookingInvalidMultipleVariableServicesError when the basket has two variable services', async () => {
      const variableServiceId = await saveVariableDurationService();
      const intakeServiceId = await saveIntakeBearingService();

      await expect(
        useCase.execute({
          ...baseInput(),
          serviceIds: [variableServiceId, intakeServiceId],
          durationMinutes: 60,
        }),
      ).rejects.toBeInstanceOf(BookingInvalidMultipleVariableServicesError);
    });

    it('throws BookingInvalidMultipleVariableServicesError when the same variable service is booked twice in one basket', async () => {
      const variableServiceId = await saveVariableDurationService();

      await expect(
        useCase.execute({
          ...baseInput(),
          serviceIds: [variableServiceId, variableServiceId],
          durationMinutes: 60,
        }),
      ).rejects.toBeInstanceOf(BookingInvalidMultipleVariableServicesError);
    });

    it('stores participantCount independently of ResourceRequirement.requiredQuantity', async () => {
      const result = await useCase.execute({
        ...baseInput(),
        participantCount: 4,
      });

      const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
      expect(saved!.participantCount).toBe(4);
    });
  });

  describe('booking window (M23-S33)', () => {
    it('rejects a start in the past with BookingScheduledInPastError', async () => {
      await expect(
        useCase.execute({ ...baseInput(), scheduledAt: `${pastDate(1)}T10:00:00.000Z` }),
      ).rejects.toBeInstanceOf(BookingScheduledInPastError);
    });

    it('rejects a start beyond the tenant maximum with BookingTooFarAheadError', async () => {
      await expect(
        useCase.execute({ ...baseInput(), scheduledAt: `${futureDate(120)}T10:00:00.000Z` }),
      ).rejects.toBeInstanceOf(BookingTooFarAheadError);
    });

    it('rejects a start inside the minimum notice with BookingTooSoonError', async () => {
      await expect(
        useCase.execute({
          ...baseInput(),
          tenantAutoApproveEnabled: false,
          tenantBookingWindow: { minBookingAdvanceHours: 24 * 10, maxBookingAdvanceDays: 90 },
        }),
      ).rejects.toBeInstanceOf(BookingTooSoonError);
    });

    it('honours a per-service maximum tighter than the tenant maximum', async () => {
      const shortWindow = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy({ maxBookingAdvanceDaysOverride: 1 })
        .build();
      await serviceRepo.save(shortWindow);

      await expect(
        useCase.execute({
          ...baseInput(),
          serviceIds: [shortWindow.id],
          scheduledAt: `${futureDate(5)}T10:00:00.000Z`,
        }),
      ).rejects.toBeInstanceOf(BookingTooFarAheadError);
    });

    it('does not create a booking when the window check fails', async () => {
      await useCase
        .execute({ ...baseInput(), scheduledAt: `${futureDate(120)}T10:00:00.000Z` })
        .catch(() => undefined);

      expect(eventBus.published).toHaveLength(0);
    });
  });

  describe('working hours', () => {
    const sunday = () => `${nextWeekday(0)}T13:00:00.000Z`;

    it('refuses a guest booking on a closed day and publishes nothing', async () => {
      await expect(
        useCase.execute({ ...baseInput(), scheduledAt: sunday() }),
      ).rejects.toBeInstanceOf(BookingSlotClosedError);
      expect(eventBus.published).toHaveLength(0);
    });

    it('refuses a start outside the working hours', async () => {
      await expect(
        useCase.execute({ ...baseInput(), scheduledAt: `${openDate(1)}T23:00:00.000Z` }),
      ).rejects.toBeInstanceOf(BookingOutsideBusinessHoursError);
    });
  });

  describe('the billing bookable-until cap (M26-S18b)', () => {
    const seedCap = (bookableUntil: string | null) =>
      guardParts.access.seed(TENANT_A, {
        status: 'ACTIVE',
        suspensionReason: null,
        operational: true,
        features: [{ key: 'BOOKING', tier: 'STANDARD' }],
        bookableUntil,
      });
    const localDate = () => utcDateToLocalDate(new Date(scheduledAt), 'America/Sao_Paulo');

    it('refuses a booking that ends on or after the cap day with BOOKING_TOO_FAR_AHEAD and stores nothing', async () => {
      seedCap(localDate());

      await expect(useCase.execute(baseInput())).rejects.toBeInstanceOf(BookingTooFarAheadError);

      expect(await bookingRepo.findAllByTenant(TENANT_A)).toHaveLength(0);
    });

    it('accepts a booking that ends before the cap day', async () => {
      seedCap(addDaysUTC(localDate(), 2));

      const result = await useCase.execute(baseInput());

      expect(result.status).toBe(BookingStatus.PENDING);
    });

    it('is unchanged without a cap', async () => {
      seedCap(null);

      await expect(useCase.execute(baseInput())).resolves.toMatchObject({
        status: BookingStatus.PENDING,
      });
    });

    it('takes the shared lock for the tenant first, then reads the cap uncached (docs/LOCK_CATALOG.md B-U1)', async () => {
      // One timeline for both operations: the lock must already be held when the cap is read.
      let locksHeldWhenCapWasRead = -1;
      const readCap = guardParts.access.getBookableUntil.bind(guardParts.access);
      jest.spyOn(guardParts.access, 'getBookableUntil').mockImplementation((tenantId) => {
        locksHeldWhenCapWasRead = guardParts.lock.calls.length;
        return readCap(tenantId);
      });

      await useCase.execute(baseInput());

      expect(locksHeldWhenCapWasRead).toBe(1);
      expect(guardParts.lock.calls).toEqual([{ mode: 'shared', tenantId: TENANT_A }]);
      expect(guardParts.access.getBookableUntilCalls).toEqual([TENANT_A]);
    });

    it("is scoped by tenant: another tenant's cap never refuses this tenant's booking", async () => {
      guardParts.access.seed('10000000-0000-4000-8000-0000000000bb', {
        status: 'ACTIVE',
        suspensionReason: null,
        operational: true,
        features: [],
        bookableUntil: localDate(),
      });

      await expect(useCase.execute(baseInput())).resolves.toBeDefined();
    });
  });

  // TD65: the booking is born APPROVED only when every service resolves to AUTO_CONFIRM.
  describe('approval mode', () => {
    const findOccupancy = async (result: { lines: { lineId: string }[] }) =>
      occupancyRepo.findOccupancyByBookingLines(
        TENANT_A,
        result.lines.map((l) => l.lineId),
      );

    const saveService = async (policy: {
      defaultApprovalMode: 'AUTO_CONFIRM' | 'MANUAL_APPROVAL' | null;
    }) => {
      const service = new ServiceBuilder().withTenantId(TENANT_A).withBookingPolicy(policy).build();
      await serviceRepo.save(service);
      return service.id;
    };

    it('creates an APPROVED guest booking when the tenant default is on and the service has no override', async () => {
      const result = await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true });

      expect(result.status).toBe(BookingStatus.APPROVED);
      const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
      expect(saved!.approvedBy).toBeNull();
      expect(saved!.createdByStaffId).toBeNull();
      expect(saved!.approvedAt).toBeInstanceOf(Date);
    });

    it('publishes BookingApproved with a null approver and no BookingRequested', async () => {
      await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true });

      expect(eventBus.published.map((e) => e.eventName)).toEqual(['BookingApproved']);
      expect(eventBus.published[0].data).toMatchObject({ approvedBy: null });
    });

    it('takes a COMMITTED occupancy with no hold expiry', async () => {
      const result = await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true });

      const rows = await findOccupancy(result);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.lockState === 'COMMITTED' && r.holdExpiresAt === null)).toBe(true);
    });

    it('lets a service AUTO_CONFIRM override win over a tenant default that is off', async () => {
      const autoId = await saveService({ defaultApprovalMode: 'AUTO_CONFIRM' });

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [autoId],
        tenantAutoApproveEnabled: false,
      });

      expect(result.status).toBe(BookingStatus.APPROVED);
    });

    it('keeps a MANUAL_APPROVAL service PENDING even when the tenant default is on', async () => {
      const manualId = await saveService({ defaultApprovalMode: 'MANUAL_APPROVAL' });

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [manualId],
        tenantAutoApproveEnabled: true,
      });

      expect(result.status).toBe(BookingStatus.PENDING);
      expect(eventBus.published.map((e) => e.eventName)).toEqual(['BookingRequested']);
    });

    // A degenerate (LOCATION-fallback) manual booking keeps the non-exclusive REQUESTED row with no
    // expiry; only AUTO_CONFIRM commits.
    it('keeps a degenerate manual booking PENDING on a REQUESTED occupancy with no expiry', async () => {
      const result = await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: false });

      expect(result.status).toBe(BookingStatus.PENDING);
      const rows = await findOccupancy(result);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.lockState === 'REQUESTED' && r.holdExpiresAt === null)).toBe(true);
    });

    // A service with a real resource requirement, so the booking takes an exclusive hold.
    const saveResourceBackedService = async (
      defaultApprovalMode: 'AUTO_CONFIRM' | 'MANUAL_APPROVAL' | null,
      manualHoldMinutes: number | null,
    ) => {
      const location = new ResourceBuilder()
        .withTenantId(TENANT_A)
        .withType(ResourceType.LOCATION)
        .build();
      await resourceRepo.save(location);
      const service = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy({ defaultApprovalMode, manualHoldMinutes })
        .withResourceRequirements([
          ResourceRequirement.create({
            type: ResourceType.LOCATION,
            selectionMode: 'NONE',
            resourcePoolIds: [location.id],
            requiredQuantity: 1,
          }),
        ])
        .build();
      await serviceRepo.save(service);
      return service.id;
    };

    it('keeps a resource-backed MANUAL_APPROVAL booking PENDING on a HOLD with an expiry', async () => {
      const manualId = await saveResourceBackedService('MANUAL_APPROVAL', null);

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [manualId],
        tenantAutoApproveEnabled: true,
      });

      expect(result.status).toBe(BookingStatus.PENDING);
      expect(eventBus.published.map((e) => e.eventName)).toEqual(['BookingRequested']);
      const rows = await findOccupancy(result);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.lockState === 'HOLD' && r.holdExpiresAt !== null)).toBe(true);
    });

    it('holds a mixed basket PENDING for the longest manual hold, never COMMITTED', async () => {
      const autoId = await saveResourceBackedService('AUTO_CONFIRM', null);
      const shortManualId = await saveResourceBackedService('MANUAL_APPROVAL', 45);
      const longManualId = await saveResourceBackedService('MANUAL_APPROVAL', 90);
      const before = Date.now();

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [autoId, shortManualId, longManualId],
        tenantAutoApproveEnabled: true,
      });

      expect(result.status).toBe(BookingStatus.PENDING);
      expect(eventBus.published.map((e) => e.eventName)).toEqual(['BookingRequested']);
      const rows = await findOccupancy(result);
      expect(rows.every((r) => r.lockState === 'HOLD')).toBe(true);
      for (const row of rows) {
        expect(Math.abs(row.holdExpiresAt!.getTime() - (before + 90 * 60_000))).toBeLessThan(
          60_000,
        );
      }
    });

    it('stays PENDING when only some services of the basket resolve to AUTO_CONFIRM', async () => {
      const autoId = await saveService({ defaultApprovalMode: 'AUTO_CONFIRM' });
      const manualId = await saveService({ defaultApprovalMode: 'MANUAL_APPROVAL' });

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [autoId, manualId],
        tenantAutoApproveEnabled: false,
      });

      expect(result.status).toBe(BookingStatus.PENDING);
    });

    // Negative guarantee: auto-confirm does not exempt the minimum notice (only UC-108 staff do).
    it('still enforces the minimum notice on an auto-confirmed booking', async () => {
      await expect(
        useCase.execute({
          ...baseInput(),
          tenantAutoApproveEnabled: true,
          tenantBookingWindow: { minBookingAdvanceHours: 24 * 10, maxBookingAdvanceDays: 90 },
        }),
      ).rejects.toBeInstanceOf(BookingTooSoonError);
    });

    it('still refuses an auto-confirmed booking on an occupied slot, saving and publishing nothing more', async () => {
      await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true });
      const publishedBefore = eventBus.published.length;

      await expect(
        useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true }),
      ).rejects.toBeInstanceOf(BookingSlotUnavailableError);

      expect(await bookingRepo.findAllByTenant(TENANT_A)).toHaveLength(1);
      expect(eventBus.published).toHaveLength(publishedBefore);
    });

    // The closed-day, working-hours and billing-cap gates run before the booking is built, so
    // auto-confirm must not skip them.
    it('still refuses an auto-confirmed booking on a closed day and publishes nothing', async () => {
      await expect(
        useCase.execute({
          ...baseInput(),
          tenantAutoApproveEnabled: true,
          scheduledAt: `${nextWeekday(0)}T13:00:00.000Z`,
        }),
      ).rejects.toBeInstanceOf(BookingSlotClosedError);

      expect(eventBus.published).toHaveLength(0);
      expect(await bookingRepo.findAllByTenant(TENANT_A)).toHaveLength(0);
    });

    it('still refuses an auto-confirmed start outside the working hours', async () => {
      await expect(
        useCase.execute({
          ...baseInput(),
          tenantAutoApproveEnabled: true,
          scheduledAt: `${openDate(1)}T23:00:00.000Z`,
        }),
      ).rejects.toBeInstanceOf(BookingOutsideBusinessHoursError);
    });

    it('still applies the billing bookable-until cap to an auto-confirmed booking, lock first', async () => {
      guardParts.access.seed(TENANT_A, {
        status: 'ACTIVE',
        suspensionReason: null,
        operational: true,
        features: [{ key: 'BOOKING', tier: 'STANDARD' }],
        bookableUntil: utcDateToLocalDate(new Date(scheduledAt), 'America/Sao_Paulo'),
      });

      await expect(
        useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true }),
      ).rejects.toBeInstanceOf(BookingTooFarAheadError);

      expect(guardParts.lock.calls).toEqual([{ mode: 'shared', tenantId: TENANT_A }]);
      expect(await bookingRepo.findAllByTenant(TENANT_A)).toHaveLength(0);
      expect(eventBus.published).toHaveLength(0);
    });
  });
});
