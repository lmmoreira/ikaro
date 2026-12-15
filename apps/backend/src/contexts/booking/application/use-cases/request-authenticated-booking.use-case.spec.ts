import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { addDaysUTC, utcDateToLocalDate } from '../../../../shared/utils/calendar-date';
import { createTestBookableUntilGuard } from '../../../../test/infrastructure/test-bookable-until-guard';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryServiceIntakeSchemaRepository } from '../../../../test/repositories/booking/in-memory-service-intake-schema.repository';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { AvailabilityService } from '../../domain/services/availability.service';
import { ResourceType } from '../../domain/resource.types';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { BookingSlotConflictService } from '../services/booking-slot-conflict.service';
import { BookingQuoteService } from '../services/booking-quote.service';
import { BookingIntakeValidationService } from '../services/booking-intake-validation.service';
import { PhotoExistenceService } from '../services/photo-existence.service';
import { InMemoryBookingCustomerPort } from '../../../../test/infrastructure/in-memory-booking-customer.port';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { ResourceBuilder, ServiceBuilder } from '../../../../test/builders/booking/index';
import { testAddress, testAddressProps } from '../../../../test/utils/address-helpers';
import { futureDate, nextWeekday, openSlot, pastDate } from '../../../../test/utils/date-helpers';
import { DEFAULT_TEST_BUSINESS_HOURS } from '../../../../test/utils/business-hours-fixtures';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { AddressErrorCode } from '@ikaro/types';
import {
  BookingAddressValidationError,
  BookingCustomerNotFoundError,
  BookingDurationOutOfRangeError,
  BookingInvalidMultipleVariableServicesError,
  BookingPhotoNotUploadedError,
  BookingServiceSessionNotBookableError,
  BookingSlotClosedError,
  BookingSlotUnavailableError,
  CustomerPhoneNotSetError,
  BookingScheduledInPastError,
  BookingTooFarAheadError,
  BookingTooSoonError,
} from '../../domain/errors/booking-domain.error';
import { BookingStatus } from '../../domain/booking.aggregate';
import { RequestAuthenticatedBookingUseCase } from './request-authenticated-booking.use-case';
import { InMemoryTenantStorageOperationRepository } from '../../../../test/repositories/shared/in-memory-tenant-storage-operation.repository';

const TENANT_A = '10000000-0000-4000-8000-000000000200';
const CUSTOMER_ID = '20000000-0000-4000-8000-000000000001';
const CORRELATION_ID = 'corr-auth-booking-test';

const scheduledAt = openSlot(1);

describe('RequestAuthenticatedBookingUseCase', () => {
  let serviceRepo: InMemoryServiceRepository;
  let resourceRepo: InMemoryResourceRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let intakeSchemaRepo: InMemoryServiceIntakeSchemaRepository;
  let bookingRepo: InMemoryBookingRepository;
  let eventBus: InMemoryEventBus;
  let customerProfilePort: InMemoryBookingCustomerPort;
  let storageService: InMemoryStorageService;
  let closureRepo: InMemoryScheduleClosureRepository;
  let openingRepo: InMemoryScheduleOpeningRepository;
  let useCase: RequestAuthenticatedBookingUseCase;
  let guardParts: ReturnType<typeof createTestBookableUntilGuard>;
  let serviceId: string;

  beforeEach(async () => {
    serviceRepo = new InMemoryServiceRepository();
    resourceRepo = new InMemoryResourceRepository();
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    intakeSchemaRepo = new InMemoryServiceIntakeSchemaRepository();
    eventBus = new InMemoryEventBus();
    bookingRepo = new InMemoryBookingRepository(eventBus);
    customerProfilePort = new InMemoryBookingCustomerPort();
    storageService = new InMemoryStorageService();
    const txManager = new InMemoryTransactionManager();
    guardParts = createTestBookableUntilGuard();

    closureRepo = new InMemoryScheduleClosureRepository();
    openingRepo = new InMemoryScheduleOpeningRepository();
    useCase = new RequestAuthenticatedBookingUseCase(
      customerProfilePort,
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

    customerProfilePort.setProfile(CUSTOMER_ID, {
      email: 'cliente@example.com',
      name: 'Maria Silva',
      phone: '+5531999999999',
      defaultAddress: null,
    });
  });

  const baseInput = () => ({
    scheduledAt,
    serviceIds: [serviceId],
    pickupAddress: undefined,
    beforeServicePhotoUrls: undefined as string[] | undefined,
    tenantId: TENANT_A,
    correlationId: CORRELATION_ID,
    customerId: CUSTOMER_ID,
    countryCode: 'BR',
    timezone: 'America/Sao_Paulo',
    businessHours: DEFAULT_TEST_BUSINESS_HOURS,
    tenantServiceBufferMinutes: 60,
    tenantAutoApproveEnabled: false,
    tenantBookingWindow: { minBookingAdvanceHours: 0, maxBookingAdvanceDays: 90 },
  });

  it('creates a PENDING CUSTOMER booking with customerId set', async () => {
    const result = await useCase.execute(baseInput());

    expect(result.status).toBe(BookingStatus.PENDING);
    expect(result.bookingId).toBeDefined();
    expect(result.lines).toHaveLength(1);

    const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
    expect(saved).not.toBeNull();
    expect(saved!.type).toBe('CUSTOMER');
    expect(saved!.customerId).toBe(CUSTOMER_ID);
    expect(saved!.contactEmail.address).toBe('cliente@example.com');
    expect(saved!.contactName).toBe('Maria Silva');
  });

  it('publishes BookingRequested event after commit', async () => {
    await useCase.execute(baseInput());

    expect(eventBus.published).toHaveLength(1);
    expect(eventBus.published[0].eventName).toBe('BookingRequested');
  });

  it('promotes beforeServicePhotoUrls from tmp/ to the permanent booking path', async () => {
    const tmpPath = `tmp/${TENANT_A}/upload-1/car.jpg`;
    storageService.markAsUploaded(tmpPath);

    const result = await useCase.execute({
      ...baseInput(),
      beforeServicePhotoUrls: [tmpPath],
    });

    const permanentPath = `tenants/${TENANT_A}/bookings/${result.bookingId}/upload-1/car.jpg`;
    expect(result.beforeServicePhotoUrls).toEqual([permanentPath]);
    // Proves the copy actually landed at the permanent path — not just that the tmp source was
    // deleted, which alone wouldn't catch a promotion that deletes without a successful copy.
    await expect(storageService.exists(permanentPath, 'private')).resolves.toBe(true);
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

  it('throws BookingCustomerNotFoundError when customer does not exist', async () => {
    const emptyPort = new InMemoryBookingCustomerPort();
    const unknownCustomerId = '00000000-0000-4000-8000-000000000999';
    const uc = new RequestAuthenticatedBookingUseCase(
      emptyPort,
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
      new InMemoryTenantAdmittedTransaction(),
      createTestBookableUntilGuard().guard,
    );

    await expect(
      uc.execute({ ...baseInput(), customerId: unknownCustomerId }),
    ).rejects.toBeInstanceOf(BookingCustomerNotFoundError);
  });

  it('throws CustomerPhoneNotSetError when customer has no phone', async () => {
    customerProfilePort.setProfile(CUSTOMER_ID, {
      email: 'nophone@example.com',
      name: 'Sem Telefone',
      phone: null,
      defaultAddress: null,
    });

    await expect(useCase.execute(baseInput())).rejects.toBeInstanceOf(CustomerPhoneNotSetError);
  });

  it('falls back to Customer.defaultAddress for pickupAddress when service requires pickup and body omits it', async () => {
    const pickupService = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withRequiresPickupAddress(true)
      .build();
    await serviceRepo.save(pickupService);

    const addr = testAddress();
    customerProfilePort.setProfile(CUSTOMER_ID, {
      email: 'cliente@example.com',
      name: 'Maria Silva',
      phone: '+5531999999999',
      defaultAddress: addr,
    });

    const result = await useCase.execute({ ...baseInput(), serviceIds: [pickupService.id] });

    expect(result.pickupAddress).not.toBeNull();
    expect(result.pickupAddress!.city).toBe(addr.city);
  });

  it('uses explicit pickupAddress from body over Customer.defaultAddress', async () => {
    const pickupService = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withRequiresPickupAddress(true)
      .build();
    await serviceRepo.save(pickupService);

    customerProfilePort.setProfile(CUSTOMER_ID, {
      email: 'cliente@example.com',
      name: 'Maria Silva',
      phone: '+5531999999999',
      defaultAddress: testAddress({ city: 'Uberlândia' }),
    });

    const result = await useCase.execute({
      ...baseInput(),
      serviceIds: [pickupService.id],
      pickupAddress: {
        street: 'Rua Nova',
        number: '1',
        neighborhood: 'Centro',
        city: 'Belo Horizonte',
        state: 'MG',
        zipCode: '30100000',
      },
    });

    expect(result.pickupAddress!.city).toBe('Belo Horizonte');
  });

  it('translates an invalid explicit pickupAddress into BookingAddressValidationError with field=pickupAddress', async () => {
    const pickupService = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withRequiresPickupAddress(true)
      .build();
    await serviceRepo.save(pickupService);

    const err = await useCase
      .execute({
        ...baseInput(),
        serviceIds: [pickupService.id],
        pickupAddress: testAddressProps({ zipCode: '123' }),
      })
      .catch((e) => e);
    expect(err).toBeInstanceOf(BookingAddressValidationError);
    expect((err as BookingAddressValidationError).field).toBe('pickupAddress');
    expect((err as BookingAddressValidationError).code).toBe(AddressErrorCode.POSTAL_CODE_INVALID);
  });

  it('throws BookingSlotUnavailableError when slot is taken', async () => {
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
      endsAt: new Date(new Date(scheduledAt).getTime() + 60 * 60_000),
    });

    await expect(
      useCase.execute({ ...baseInput(), serviceIds: [locationService.id] }),
    ).rejects.toBeInstanceOf(BookingSlotUnavailableError);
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

  describe('M23-S02 — variable duration + intake', () => {
    it('persists the customer-selected duration and computed quote on the line', async () => {
      const variableService = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy({
          durationPolicy: 'CUSTOMER_SELECTED',
          durationMinMinutes: 60,
          durationMaxMinutes: 240,
          durationIncrementMinutes: 30,
          pricingPolicy: 'FIXED',
        })
        .build();
      await serviceRepo.save(variableService);

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [variableService.id],
        durationMinutes: 120,
      });

      expect(result.lines[0].durationMinsAtBooking).toBe(120);
    });

    it('throws BookingDurationOutOfRangeError when durationMinutes is outside min/max', async () => {
      const variableService = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy({
          durationPolicy: 'CUSTOMER_SELECTED',
          durationMinMinutes: 60,
          durationMaxMinutes: 240,
          durationIncrementMinutes: 30,
          pricingPolicy: 'FIXED',
        })
        .build();
      await serviceRepo.save(variableService);

      await expect(
        useCase.execute({
          ...baseInput(),
          serviceIds: [variableService.id],
          durationMinutes: 30,
        }),
      ).rejects.toBeInstanceOf(BookingDurationOutOfRangeError);
    });

    it('throws BookingInvalidMultipleVariableServicesError for two CUSTOMER_SELECTED services in one basket', async () => {
      const variablePolicy = {
        durationPolicy: 'CUSTOMER_SELECTED' as const,
        durationMinMinutes: 60,
        durationMaxMinutes: 240,
        durationIncrementMinutes: 30,
        pricingPolicy: 'FIXED' as const,
      };
      const serviceA = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy(variablePolicy)
        .build();
      const serviceB = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy(variablePolicy)
        .build();
      await serviceRepo.save(serviceA);
      await serviceRepo.save(serviceB);

      await expect(
        useCase.execute({
          ...baseInput(),
          serviceIds: [serviceA.id, serviceB.id],
          durationMinutes: 90,
        }),
      ).rejects.toBeInstanceOf(BookingInvalidMultipleVariableServicesError);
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
    it('refuses a customer booking on a closed day and publishes nothing', async () => {
      await expect(
        useCase.execute({ ...baseInput(), scheduledAt: `${nextWeekday(0)}T13:00:00.000Z` }),
      ).rejects.toBeInstanceOf(BookingSlotClosedError);
      expect(eventBus.published).toHaveLength(0);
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
      expect(eventBus.published).toHaveLength(0);
    });

    it('accepts a booking that ends before the cap day, taking the shared lock first', async () => {
      seedCap(addDaysUTC(localDate(), 2));

      const result = await useCase.execute(baseInput());

      expect(result.status).toBe(BookingStatus.PENDING);
      expect(guardParts.lock.calls).toEqual([{ mode: 'shared', tenantId: TENANT_A }]);
    });
  });

  // TD65: born APPROVED when every service resolves to AUTO_CONFIRM.
  describe('approval mode', () => {
    it('creates an APPROVED CUSTOMER booking when the tenant default is on', async () => {
      const result = await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true });

      expect(result.status).toBe(BookingStatus.APPROVED);
      const saved = await bookingRepo.findById(result.bookingId, TENANT_A);
      expect(saved!.type).toBe('CUSTOMER');
      expect(saved!.customerId).toBe(CUSTOMER_ID);
      expect(saved!.approvedBy).toBeNull();
      expect(saved!.createdByStaffId).toBeNull();
    });

    it('publishes BookingApproved with a null approver and no BookingRequested', async () => {
      await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true });

      expect(eventBus.published.map((e) => e.eventName)).toEqual(['BookingApproved']);
      expect(eventBus.published[0].data).toMatchObject({ approvedBy: null });
    });

    it('takes a COMMITTED occupancy with no hold expiry', async () => {
      const result = await useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true });

      const rows = await occupancyRepo.findOccupancyByBookingLines(
        TENANT_A,
        result.lines.map((l) => l.lineId),
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.lockState === 'COMMITTED' && r.holdExpiresAt === null)).toBe(true);
    });

    it('keeps a MANUAL_APPROVAL service PENDING even when the tenant default is on', async () => {
      const manual = new ServiceBuilder()
        .withTenantId(TENANT_A)
        .withBookingPolicy({ defaultApprovalMode: 'MANUAL_APPROVAL' })
        .build();
      await serviceRepo.save(manual);

      const result = await useCase.execute({
        ...baseInput(),
        serviceIds: [manual.id],
        tenantAutoApproveEnabled: true,
      });

      expect(result.status).toBe(BookingStatus.PENDING);
      expect(eventBus.published.map((e) => e.eventName)).toEqual(['BookingRequested']);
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

    it('still enforces the minimum notice on an auto-confirmed booking', async () => {
      await expect(
        useCase.execute({
          ...baseInput(),
          tenantAutoApproveEnabled: true,
          tenantBookingWindow: { minBookingAdvanceHours: 24 * 10, maxBookingAdvanceDays: 90 },
        }),
      ).rejects.toBeInstanceOf(BookingTooSoonError);
    });

    it('still refuses an auto-confirmed booking on a closed day and publishes nothing', async () => {
      await expect(
        useCase.execute({
          ...baseInput(),
          tenantAutoApproveEnabled: true,
          scheduledAt: `${nextWeekday(0)}T13:00:00.000Z`,
        }),
      ).rejects.toBeInstanceOf(BookingSlotClosedError);

      expect(eventBus.published).toHaveLength(0);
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

    it('still refuses a customer without a phone (CustomerPhoneNotSetError) when auto-confirming', async () => {
      customerProfilePort.setProfile(CUSTOMER_ID, {
        email: 'sem@example.com',
        name: 'Sem Telefone',
        phone: null,
        defaultAddress: null,
      });

      await expect(
        useCase.execute({ ...baseInput(), tenantAutoApproveEnabled: true }),
      ).rejects.toBeInstanceOf(CustomerPhoneNotSetError);
    });
  });
});
