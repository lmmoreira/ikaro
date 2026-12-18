import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryBookingCustomerPort } from '../../../../test/infrastructure/in-memory-booking-customer.port';
import { InMemoryBookingPlatformPort } from '../../../../test/infrastructure/in-memory-booking-platform.port';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryRecurringBookingScheduleRepository } from '../../../../test/repositories/booking/in-memory-recurring-booking-schedule.repository';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import {
  ResourceBuilder,
  ScheduleClosureBuilder,
  ServiceBuilder,
} from '../../../../test/builders/booking/index';
import { addDaysUTC } from '../../../../shared/utils/calendar-date';
import { testAddress } from '../../../../test/utils/address-helpers';
import { nextWeekday } from '../../../../test/utils/date-helpers';
import { BookingStatus } from '../../domain/booking.aggregate';
import {
  BookingScheduledInPastError,
  BookingServiceNotInTenantError,
  CustomerPhoneNotSetError,
} from '../../domain/errors/booking-domain.error';
import { BookingResourceSelectionRequiredError } from '../../domain/errors/booking-service.error';
import {
  RecurringBookingScheduleConflictError,
  RecurringBookingScheduleIneligibleServiceError,
  RecurringBookingScheduleNotFoundError,
  RecurringBookingScheduleNotPendingApprovalError,
} from '../../domain/errors/recurring-booking-schedule.error';
import {
  RecurringBookingSchedule,
  RequestRecurringBookingScheduleOptions,
} from '../../domain/recurring-booking-schedule.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { AvailabilityService } from '../../domain/services/availability.service';
import { Resource } from '../../domain/resource.aggregate';
import { Service } from '../../domain/service.aggregate';
import { ApproveRecurringBookingScheduleUseCase } from './approve-recurring-booking-schedule.use-case';

const TENANT = '10000000-0000-4000-8000-000000000400';
const OTHER_TENANT = '10000000-0000-4000-8000-000000000401';
const CUSTOMER_ID = '20000000-0000-4000-8000-000000000002';
const STAFF_ID = '30000000-0000-4000-8000-000000000003';
const CORRELATION_ID = 'corr-approve-test';
const TIMEZONE = 'America/Sao_Paulo';
const STARTS_ON = nextWeekday(2);
const ENDS_ON = addDaysUTC(STARTS_ON, 28); // five Tuesdays, both ends included

describe('ApproveRecurringBookingScheduleUseCase', () => {
  let scheduleRepo: InMemoryRecurringBookingScheduleRepository;
  let bookingRepo: InMemoryBookingRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let closureRepo: InMemoryScheduleClosureRepository;
  let customerPort: InMemoryBookingCustomerPort;
  let serviceRepo: InMemoryServiceRepository;
  let resourceRepo: InMemoryResourceRepository;
  let eventBus: InMemoryEventBus;
  let useCase: ApproveRecurringBookingScheduleUseCase;
  let serviceId: string;
  // The CUSTOMER_CHOICE requirement the seeded schedule's pick fills (TD72: a stored pick names it).
  let requirementId: string | null;
  let resourceId: string;

  async function useService(service: Service): Promise<void> {
    await serviceRepo.save(service);
    serviceId = service.id;
    requirementId =
      service.resourceRequirements.find((r) => r.selectionMode === 'CUSTOMER_CHOICE')?.id ?? null;
  }

  function pendingSchedule(
    overrides: {
      assignmentPolicy?: 'FIXED_ASSIGNMENT' | 'RESOLVE_PER_OCCURRENCE';
      resourceAssignments?: RequestRecurringBookingScheduleOptions['resourceAssignments'];
    } = {},
  ): RecurringBookingSchedule {
    const policy = overrides.assignmentPolicy ?? 'FIXED_ASSIGNMENT';
    const schedule = RecurringBookingSchedule.request({
      tenantId: TENANT,
      customerId: CUSTOMER_ID,
      serviceId,
      recurrence: {
        frequency: 'WEEKLY',
        daysOfWeek: ['tuesday'],
        startTime: '10:00',
        durationMinutes: 120,
      },
      startsOn: STARTS_ON,
      endsOn: ENDS_ON,
      maxTermDays: 90,
      assignmentPolicy: policy,
      resourceAssignments:
        overrides.resourceAssignments ??
        (policy === 'FIXED_ASSIGNMENT'
          ? [
              {
                resourceId,
                resourceType: ResourceType.ROOM,
                requirementId,
                requiredQuantityPosition: null,
              },
            ]
          : []),
      status: 'PENDING_APPROVAL',
      approvalHoldExpiresAt: new Date(Date.now() + 30 * 60_000),
      createdByStaffId: null,
      correlationId: CORRELATION_ID,
    });
    schedule.clearDomainEvents();
    scheduleRepo.seed(schedule);
    return schedule;
  }

  function approve(scheduleId: string, tenantId = TENANT) {
    return useCase.execute({
      scheduleId,
      tenantId,
      correlationId: CORRELATION_ID,
      timezone: TIMEZONE,
      actorId: STAFF_ID,
    });
  }

  beforeEach(async () => {
    eventBus = new InMemoryEventBus();
    scheduleRepo = new InMemoryRecurringBookingScheduleRepository(eventBus);
    bookingRepo = new InMemoryBookingRepository(eventBus);
    occupancyRepo = new InMemoryResourceOccupancyRepository();
    closureRepo = new InMemoryScheduleClosureRepository();
    serviceRepo = new InMemoryServiceRepository();
    resourceRepo = new InMemoryResourceRepository();
    customerPort = new InMemoryBookingCustomerPort();
    customerPort.setProfile(CUSTOMER_ID, {
      email: 'ana@example.com',
      name: 'Ana Souza',
      phone: '+5531999999999',
      defaultAddress: null,
    });

    const resource = new ResourceBuilder().withTenantId(TENANT).withType(ResourceType.ROOM).build();
    await resourceRepo.save(resource);
    resourceId = resource.id;
    const service = new ServiceBuilder()
      .withTenantId(TENANT)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'CUSTOMER_CHOICE' }),
      ])
      .withBookingPolicy({ recurrenceEligible: true, defaultApprovalMode: 'MANUAL_APPROVAL' })
      .build();
    await useService(service);

    useCase = new ApproveRecurringBookingScheduleUseCase(
      scheduleRepo,
      serviceRepo,
      bookingRepo,
      customerPort,
      resourceRepo,
      occupancyRepo,
      closureRepo,
      new InMemoryScheduleOpeningRepository(),
      new InMemoryBookingPlatformPort(),
      new InMemoryTenantLock(),
      new InMemoryTransactionManager(),
      new AvailabilityService(),
    );
  });

  it('activates the schedule and materializes one APPROVED booking per occurrence', async () => {
    const schedule = pendingSchedule();

    const result = await approve(schedule.id);

    expect(result).toEqual({ id: schedule.id, status: 'ACTIVE', occurrenceCount: 5 });
    const saved = await scheduleRepo.findById(schedule.id, TENANT);
    expect(saved?.status).toBe('ACTIVE');
    expect(saved?.approvedByStaffId).toBe(STAFF_ID);
    expect(saved?.approvalHoldExpiresAt).toBeNull();
    const bookings = await bookingRepo.findAllByTenant(TENANT);
    expect(bookings).toHaveLength(5);
    expect(bookings.every((b) => b.status === BookingStatus.APPROVED)).toBe(true);
    expect(bookings.every((b) => b.recurringScheduleId === schedule.id)).toBe(true);
    expect(bookings.every((b) => b.approvedBy === STAFF_ID)).toBe(true);
  });

  it("snapshots the customer's contact details, with the default address as the contact address", async () => {
    const address = testAddress();
    customerPort.setProfile(CUSTOMER_ID, {
      email: 'ana@example.com',
      name: 'Ana Souza',
      phone: '+5531999999999',
      defaultAddress: address,
    });
    const schedule = pendingSchedule();

    await approve(schedule.id);

    const [booking] = await bookingRepo.findAllByTenant(TENANT);
    expect(booking.contactName).toBe('Ana Souza');
    expect(booking.contactEmail.address).toBe('ana@example.com');
    expect(booking.contactPhone.value).toBe('+5531999999999');
    expect(booking.contactAddress?.street).toBe(address.street);
    expect(booking.pickupAddress).toBeNull();
  });

  it('creates the occurrences APPROVED whatever the service defaultApprovalMode says', async () => {
    const schedule = pendingSchedule();

    await approve(schedule.id);

    // The fixture service is MANUAL_APPROVAL, so a one-off booking of it would be PENDING.
    const bookings = await bookingRepo.findAllByTenant(TENANT);
    expect(bookings.map((b) => b.status)).toEqual(Array(5).fill(BookingStatus.APPROVED));
  });

  it('publishes Created for the schedule and no booking events for the occurrences', async () => {
    const schedule = pendingSchedule();

    await approve(schedule.id);

    expect(eventBus.published.map((e) => e.eventName)).toEqual(['RecurringBookingScheduleCreated']);
  });

  it('materializes a RESOLVE_PER_OCCURRENCE schedule by resolving each occurrence', async () => {
    const pooled = new ServiceBuilder()
      .withTenantId(TENANT)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
      ])
      .withBookingPolicy({ recurrenceEligible: true, defaultApprovalMode: 'MANUAL_APPROVAL' })
      .build();
    await useService(pooled);
    const schedule = pendingSchedule({ assignmentPolicy: 'RESOLVE_PER_OCCURRENCE' });

    const result = await approve(schedule.id);

    expect(result.occurrenceCount).toBe(5);
  });

  it('materializes a bundle: the stored pick plus the resolved resource, both held in every occurrence', async () => {
    const equipment = new ResourceBuilder()
      .withTenantId(TENANT)
      .withType(ResourceType.EQUIPMENT)
      .build();
    await resourceRepo.save(equipment);
    const bundle = new ServiceBuilder()
      .withTenantId(TENANT)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'CUSTOMER_CHOICE' }),
        ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
      ])
      .withBookingPolicy({ recurrenceEligible: true, defaultApprovalMode: 'MANUAL_APPROVAL' })
      .build();
    await useService(bundle);
    const schedule = pendingSchedule();

    const result = await approve(schedule.id);

    expect(result.occurrenceCount).toBe(5);
    const windows = await occupancyRepo.findActiveWindows(
      TENANT,
      [resourceId, equipment.id],
      new Date(0),
      new Date('2100-01-01T00:00:00Z'),
    );
    expect(windows.filter((w) => w.resourceId === resourceId)).toHaveLength(5);
    expect(windows.filter((w) => w.resourceId === equipment.id)).toHaveLength(5);
  });

  it('refuses a bundle approval, creating nothing, when only the resolved requirement has no free resource', async () => {
    const equipment = new ResourceBuilder()
      .withTenantId(TENANT)
      .withType(ResourceType.EQUIPMENT)
      .build();
    await resourceRepo.save(equipment);
    const bundle = new ServiceBuilder()
      .withTenantId(TENANT)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'CUSTOMER_CHOICE' }),
        ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
      ])
      .withBookingPolicy({ recurrenceEligible: true, defaultApprovalMode: 'MANUAL_APPROVAL' })
      .build();
    await useService(bundle);
    const schedule = pendingSchedule();
    const taken = new Date(`${addDaysUTC(STARTS_ON, 7)}T13:00:00.000Z`); // 10:00 local
    occupancyRepo.seed(TENANT, 'other-line', {
      resourceId: equipment.id,
      resourceType: ResourceType.EQUIPMENT,
      resourceName: 'Projetor',
      requirementId: null,
      legIndex: null,
      quantityPosition: null,
      selectionMode: 'AUTO_ANY',
      isBundleMember: false,
      gapMinutes: null,
      gapSource: null,
      startsAt: taken,
      endsAt: new Date(taken.getTime() + 60 * 60_000),
    });

    await expect(approve(schedule.id)).rejects.toThrow(RecurringBookingScheduleConflictError);

    expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    const windows = await occupancyRepo.findActiveWindows(
      TENANT,
      [resourceId],
      new Date(0),
      new Date('2100-01-01T00:00:00Z'),
    );
    expect(windows).toHaveLength(0);
  });

  describe('refusals', () => {
    it('throws not-found for an unknown schedule', async () => {
      await expect(approve('00000000-0000-7000-8000-0000000000aa')).rejects.toThrow(
        RecurringBookingScheduleNotFoundError,
      );
    });

    it("never reaches another tenant's schedule", async () => {
      const schedule = pendingSchedule();

      await expect(approve(schedule.id, OTHER_TENANT)).rejects.toThrow(
        RecurringBookingScheduleNotFoundError,
      );
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    });

    it('refuses a schedule that was already resolved (race: another decision won)', async () => {
      const schedule = pendingSchedule();
      await approve(schedule.id);

      await expect(approve(schedule.id)).rejects.toThrow(
        RecurringBookingScheduleNotPendingApprovalError,
      );
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(5);
    });

    it('refuses a request past its hold deadline even though the expiry job has not run', async () => {
      const schedule = pendingSchedule();
      jest.useFakeTimers({ now: Date.now() + 31 * 60_000, doNotFake: ['nextTick'] });
      try {
        await expect(approve(schedule.id)).rejects.toThrow(
          RecurringBookingScheduleNotPendingApprovalError,
        );
      } finally {
        jest.useRealTimers();
      }
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    });

    it('refuses the whole approval when a closure appeared while it waited, creating nothing', async () => {
      const schedule = pendingSchedule();
      const closedDay = addDaysUTC(STARTS_ON, 14);
      await closureRepo.save(
        new ScheduleClosureBuilder().withTenantId(TENANT).withDate(closedDay).build(),
      );

      const err = await approve(schedule.id).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(RecurringBookingScheduleConflictError);
      expect((err as RecurringBookingScheduleConflictError).conflicts).toEqual([
        expect.objectContaining({ reason: 'CLOSED' }),
      ]);
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
      // Nothing was saved, so no event reached the outbox. (The in-memory repository hands back the
      // same instance, so the persisted status is asserted in the real-Postgres integration spec.)
      expect(eventBus.published).toHaveLength(0);
    });

    it('refuses the whole approval when a slot was taken while it waited', async () => {
      const schedule = pendingSchedule();
      const taken = new Date(`${addDaysUTC(STARTS_ON, 7)}T13:00:00.000Z`); // 10:00 local
      occupancyRepo.seed(TENANT, 'other-line', {
        resourceId,
        resourceType: ResourceType.ROOM,
        resourceName: 'Sala Aurora',
        requirementId: null,
        legIndex: null,
        quantityPosition: null,
        selectionMode: 'CUSTOMER_CHOICE',
        isBundleMember: false,
        gapMinutes: null,
        gapSource: null,
        startsAt: taken,
        endsAt: new Date(taken.getTime() + 60 * 60_000),
      });

      await expect(approve(schedule.id)).rejects.toThrow(RecurringBookingScheduleConflictError);
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    });

    it('fails with CustomerPhoneNotSetError when the customer has no phone', async () => {
      customerPort.setProfile(CUSTOMER_ID, {
        email: 'ana@example.com',
        name: 'Ana Souza',
        phone: null,
        defaultAddress: null,
      });
      const schedule = pendingSchedule();

      await expect(approve(schedule.id)).rejects.toThrow(CustomerPhoneNotSetError);
    });

    it('refuses the approval, creating nothing, when the service no longer has recurrence enabled', async () => {
      const switchedOff = new ServiceBuilder()
        .withTenantId(TENANT)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'CUSTOMER_CHOICE' }),
        ])
        .withBookingPolicy({ recurrenceEligible: false, defaultApprovalMode: 'MANUAL_APPROVAL' })
        .build();
      await useService(switchedOff);
      const schedule = pendingSchedule();

      await expect(approve(schedule.id)).rejects.toThrow(
        RecurringBookingScheduleIneligibleServiceError,
      );
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    });

    it('refuses the approval when the service no longer yields the policy the schedule was accepted under', async () => {
      const nowAutomatic = new ServiceBuilder()
        .withTenantId(TENANT)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ])
        .withBookingPolicy({ recurrenceEligible: true, defaultApprovalMode: 'MANUAL_APPROVAL' })
        .build();
      await useService(nowAutomatic);
      // Accepted as FIXED_ASSIGNMENT (a customer-chosen room), then the manager made the room automatic.
      const schedule = pendingSchedule();

      await expect(approve(schedule.id)).rejects.toThrow(
        RecurringBookingScheduleIneligibleServiceError,
      );
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    });

    it('throws when the service no longer exists in the tenant', async () => {
      const schedule = pendingSchedule();
      serviceRepo = new InMemoryServiceRepository();
      useCase = new ApproveRecurringBookingScheduleUseCase(
        scheduleRepo,
        serviceRepo,
        bookingRepo,
        customerPort,
        resourceRepo,
        occupancyRepo,
        closureRepo,
        new InMemoryScheduleOpeningRepository(),
        new InMemoryBookingPlatformPort(),
        new InMemoryTenantLock(),
        new InMemoryTransactionManager(),
        new AvailabilityService(),
      );

      await expect(approve(schedule.id)).rejects.toThrow(BookingServiceNotInTenantError);
    });
  });

  // M23-S35 — a request can wait for staff past some of its own occurrences; approval never books
  // one that has already started. The term is five Tuesdays (10:00 local = 13:00Z).
  describe('occurrences that started while the request waited', () => {
    const tuesday = (index: number) => addDaysUTC(STARTS_ON, 7 * index);
    const startOf = (index: number) => new Date(`${tuesday(index)}T13:00:00.000Z`);

    function freezeAt(now: Date): void {
      jest.useFakeTimers({ now, doNotFake: ['nextTick'] });
    }

    afterEach(() => jest.useRealTimers());

    it('books only the occurrences still ahead, dropping the one starting exactly now', async () => {
      freezeAt(startOf(1));
      const schedule = pendingSchedule();

      const result = await approve(schedule.id);

      expect(result.occurrenceCount).toBe(3);
      const bookings = await bookingRepo.findAllByTenant(TENANT);
      expect(bookings.map((b) => b.scheduledAt.toISOString()).sort()).toEqual([
        startOf(2).toISOString(),
        startOf(3).toISOString(),
        startOf(4).toISOString(),
      ]);
      expect((await scheduleRepo.findById(schedule.id, TENANT))?.status).toBe('ACTIVE');
    });

    it('does not let a past occurrence on a since-closed day refuse the approval', async () => {
      // The closure was added while its day was still ahead; only then does the day pass.
      await closureRepo.save(
        new ScheduleClosureBuilder().withTenantId(TENANT).withDate(tuesday(0)).build(),
      );
      freezeAt(new Date(startOf(1).getTime() + 3_600_000));
      const schedule = pendingSchedule();

      const result = await approve(schedule.id);

      expect(result.occurrenceCount).toBe(3);
    });

    it('holds a booking on the resource for each remaining occurrence, none for the dropped ones', async () => {
      freezeAt(new Date(startOf(0).getTime() + 3_600_000));
      const schedule = pendingSchedule();

      await approve(schedule.id);

      const bookings = await bookingRepo.findAllByTenant(TENANT);
      expect(bookings).toHaveLength(4);
      const held = await occupancyRepo.findActiveWindows(
        TENANT,
        [resourceId],
        new Date(startOf(0).getTime() - 86_400_000),
        new Date(startOf(4).getTime() + 86_400_000),
      );
      expect(held).toHaveLength(4);
    });

    it('refuses with BookingScheduledInPastError when every occurrence has started, leaving the request pending', async () => {
      freezeAt(new Date(startOf(4).getTime() + 3_600_000));
      const schedule = pendingSchedule();

      await expect(approve(schedule.id)).rejects.toThrow(BookingScheduledInPastError);

      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
      expect(eventBus.published).toHaveLength(0);
    });
  });
  describe('two choice requirements of one resource type (TD72)', () => {
    let kit: Resource;
    let camera: Resource;
    let kitRequirement: ResourceRequirement;
    let cameraRequirement: ResourceRequirement;
    let editable: ServiceBuilder;

    const choice = (label: string) =>
      ResourceRequirement.create({
        type: ResourceType.EQUIPMENT,
        selectionMode: 'CUSTOMER_CHOICE',
        label,
      });
    const picks = (kitReq: string | null, cameraReq: string | null) => [
      {
        resourceId: kit.id,
        resourceType: ResourceType.EQUIPMENT,
        requirementId: kitReq,
        requiredQuantityPosition: null,
      },
      {
        resourceId: camera.id,
        resourceType: ResourceType.EQUIPMENT,
        requirementId: cameraReq,
        requiredQuantityPosition: null,
      },
    ];

    beforeEach(async () => {
      [kit, camera] = await Promise.all(
        [1, 2].map(async () => {
          const resource = new ResourceBuilder()
            .withTenantId(TENANT)
            .withType(ResourceType.EQUIPMENT)
            .build();
          await resourceRepo.save(resource);
          return resource;
        }),
      );
      kitRequirement = choice('Lighting kit');
      cameraRequirement = choice('Camera');
      editable = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingPolicy({ recurrenceEligible: true, defaultApprovalMode: 'MANUAL_APPROVAL' });
      await useService(
        editable.withResourceRequirements([kitRequirement, cameraRequirement]).build(),
      );
    });

    // The service as an edit left it while the request waited (same id, other requirements).
    const edit = (requirements: ResourceRequirement[]) =>
      serviceRepo.save(editable.withId(serviceId).withResourceRequirements(requirements).build());

    it('holds each stored pick under the requirement it was stored for', async () => {
      const schedule = pendingSchedule({
        resourceAssignments: picks(kitRequirement.id, cameraRequirement.id),
      });

      const result = await approve(schedule.id);

      expect(result.occurrenceCount).toBe(5);
      const bookings = await bookingRepo.findAllByTenant(TENANT);
      const assignments = await occupancyRepo.findAssignmentsByBookingLines(
        TENANT,
        bookings.flatMap((booking) => booking.lines.map((line) => line.lineId)),
      );
      const byRequirement = (requirementId: string) => [
        ...new Set(
          assignments.filter((a) => a.requirementId === requirementId).map((a) => a.resourceId),
        ),
      ];
      expect(byRequirement(kitRequirement.id)).toEqual([kit.id]);
      expect(byRequirement(cameraRequirement.id)).toEqual([camera.id]);
    });

    it('refuses, creating nothing, when a requirement was replaced and its new one has no pick', async () => {
      const schedule = pendingSchedule({
        resourceAssignments: picks(kitRequirement.id, cameraRequirement.id),
      });
      await edit([choice('Tripod'), cameraRequirement]);

      await expect(approve(schedule.id)).rejects.toThrow(/Tripod/);

      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    });

    it('never hands the resource of a removed requirement to another requirement of the type', async () => {
      const schedule = pendingSchedule({
        resourceAssignments: picks(kitRequirement.id, cameraRequirement.id),
      });
      const tripod = choice('Tripod');
      await edit([tripod, cameraRequirement]);

      await expect(approve(schedule.id)).rejects.toThrow(BookingResourceSelectionRequiredError);

      const held = await occupancyRepo.findActiveWindows(
        TENANT,
        [kit.id],
        new Date(0),
        new Date('2100-01-01T00:00:00Z'),
      );
      expect(held).toHaveLength(0);
    });

    it('refuses a stored pick without a requirement instead of matching it by type', async () => {
      const schedule = pendingSchedule({ resourceAssignments: picks(null, null) });

      await expect(approve(schedule.id)).rejects.toThrow(BookingResourceSelectionRequiredError);
      expect(await bookingRepo.findAllByTenant(TENANT)).toHaveLength(0);
    });

    it('refuses when the only choice requirement stopped being a choice', async () => {
      const schedule = pendingSchedule({
        resourceAssignments: picks(kitRequirement.id, cameraRequirement.id),
      });
      await edit([
        ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
      ]);

      await expect(approve(schedule.id)).rejects.toThrow(
        RecurringBookingScheduleIneligibleServiceError,
      );
    });
  });
});
