import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { ServiceBuilder } from '../../../../test/builders/booking/service.builder';
import { InMemoryRecurringBookingScheduleRepository } from '../../../../test/repositories/booking/in-memory-recurring-booking-schedule.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { ResourceBuilder } from '../../../../test/builders/booking/resource.builder';
import { InMemoryBookingPlatformPort } from '../../../../test/infrastructure/in-memory-booking-platform.port';
import { RecurringScheduleRenewalService } from '../services/recurring-schedule-renewal.service';
import { RecurringBookingScheduleNotFoundError } from '../../domain/errors/recurring-booking-schedule.error';
import { RecurringBookingScheduleBuilder } from '../../../../test/builders/booking/index';
import { addDaysUTC, todayInTimezone } from '../../../../shared/utils/calendar-date';
import { RecurringBookingSchedule } from '../../domain/recurring-booking-schedule.aggregate';
import { ResourceType } from '../../domain/resource.types';
import { GetRecurringBookingScheduleUseCase } from './get-recurring-booking-schedule.use-case';
import { toRecurringBookingScheduleResult } from './recurring-booking-schedule-result.helpers';

const TENANT = '10000000-0000-4000-8000-000000000401';
const OTHER_TENANT = '10000000-0000-4000-8000-000000000499';
const SERVICE_ID = 'service-1';
const TENANT_TIMEZONE = 'America/Sao_Paulo';

function schedule(
  customerId: string,
  tenantId = TENANT,
  status: 'ACTIVE' | 'PENDING_APPROVAL' = 'ACTIVE',
  resourceId = 'res-1',
): RecurringBookingSchedule {
  return RecurringBookingSchedule.request({
    tenantId,
    customerId,
    serviceId: SERVICE_ID,
    recurrence: {
      frequency: 'WEEKLY',
      daysOfWeek: ['tuesday'],
      startTime: '10:00',
      durationMinutes: 60,
    },
    // Relative to the tenant's today, never a calendar date: `renewable` turns true inside the
    // renewal window before `endsOn`, so a fixed date makes this suite fail once that day arrives.
    startsOn: addDaysUTC(todayInTimezone(TENANT_TIMEZONE), -30),
    endsOn: addDaysUTC(todayInTimezone(TENANT_TIMEZONE), 60),
    maxTermDays: 90,
    assignmentPolicy: 'FIXED_ASSIGNMENT',
    resourceAssignments: [
      {
        resourceId,
        resourceType: ResourceType.ROOM,
        requirementId: null,
        requiredQuantityPosition: null,
      },
    ],
    status,
    approvalHoldExpiresAt: status === 'PENDING_APPROVAL' ? new Date('2099-01-01T00:00:00Z') : null,
    createdByStaffId: null,
    correlationId: 'corr-1',
  });
}

describe('GetRecurringBookingScheduleUseCase', () => {
  let scheduleRepo: InMemoryRecurringBookingScheduleRepository;
  let serviceRepo: InMemoryServiceRepository;
  let resourceRepo: InMemoryResourceRepository;
  let platform: InMemoryBookingPlatformPort;
  let renewalService: RecurringScheduleRenewalService;
  let useCase: GetRecurringBookingScheduleUseCase;

  beforeEach(async () => {
    scheduleRepo = new InMemoryRecurringBookingScheduleRepository(new InMemoryEventBus());
    serviceRepo = new InMemoryServiceRepository();
    resourceRepo = new InMemoryResourceRepository();
    await serviceRepo.save(
      new ServiceBuilder().withId(SERVICE_ID).withTenantId(TENANT).withName('Sala Aurora').build(),
    );
    platform = new InMemoryBookingPlatformPort();
    renewalService = new RecurringScheduleRenewalService(platform, scheduleRepo);
    useCase = new GetRecurringBookingScheduleUseCase(
      scheduleRepo,
      serviceRepo,
      resourceRepo,
      renewalService,
    );
  });

  it("returns the owner's schedule in the list-item shape, with the service name", async () => {
    const own = schedule('customer-a');
    scheduleRepo.seed(own);

    const result = await useCase.execute({
      scheduleId: own.id,
      tenantId: TENANT,
      customerId: 'customer-a',
    });

    expect(result).toEqual(
      toRecurringBookingScheduleResult(
        own,
        { name: 'Sala Aurora', resourceRequirements: [] },
        false,
      ),
    );
    expect(result.serviceName).toBe('Sala Aurora');
  });

  it('returns any schedule of the tenant when customerId is omitted (STAFF|MANAGER)', async () => {
    const own = schedule('customer-a');
    scheduleRepo.seed(own);

    const result = await useCase.execute({ scheduleId: own.id, tenantId: TENANT });

    expect(result.id).toBe(own.id);
    expect(result.customerId).toBe('customer-a');
  });

  describe('resource names (UC-071)', () => {
    async function seedPickedResource(tenantId = TENANT) {
      const room = new ResourceBuilder().withTenantId(tenantId).withName('Sala Lumen').build();
      await resourceRepo.save(room);
      return room;
    }

    it('names the picked resource when a STAFF|MANAGER reads the schedule (no customerId)', async () => {
      const room = await seedPickedResource();
      const pending = schedule('customer-a', TENANT, 'PENDING_APPROVAL', room.id);
      scheduleRepo.seed(pending);

      const result = await useCase.execute({ scheduleId: pending.id, tenantId: TENANT });

      expect(result.resourceAssignments).toEqual([
        {
          resourceType: ResourceType.ROOM,
          resourceId: room.id,
          resourceName: 'Sala Lumen',
          requirementId: null,
          requirementLabel: null,
        },
      ]);
    });

    it('never names a resource in a customer read, even for their own schedule', async () => {
      const room = await seedPickedResource();
      const own = schedule('customer-a', TENANT, 'ACTIVE', room.id);
      scheduleRepo.seed(own);

      const result = await useCase.execute({
        scheduleId: own.id,
        tenantId: TENANT,
        customerId: 'customer-a',
      });

      expect(result.resourceAssignments).toEqual([
        {
          resourceType: ResourceType.ROOM,
          resourceId: room.id,
          requirementId: null,
          requirementLabel: null,
        },
      ]);
      expect(JSON.stringify(result)).not.toContain('Sala Lumen');
    });

    it("does not take a name from another tenant's resource with the same id", async () => {
      const foreign = await seedPickedResource(OTHER_TENANT);
      const own = schedule('customer-a', TENANT, 'ACTIVE', foreign.id);
      scheduleRepo.seed(own);

      const result = await useCase.execute({ scheduleId: own.id, tenantId: TENANT });

      expect(result.resourceAssignments).toEqual([
        {
          resourceType: ResourceType.ROOM,
          resourceId: foreign.id,
          requirementId: null,
          requirementLabel: null,
        },
      ]);
    });

    it('leaves a schedule with no pick without names and reads no resource', async () => {
      const result = await useCase.execute({
        scheduleId: (() => {
          const none = RecurringBookingSchedule.request({
            tenantId: TENANT,
            customerId: 'customer-a',
            serviceId: SERVICE_ID,
            recurrence: {
              frequency: 'WEEKLY',
              daysOfWeek: ['tuesday'],
              startTime: '10:00',
              durationMinutes: 60,
            },
            startsOn: '2026-09-01',
            endsOn: '2026-11-24',
            maxTermDays: 90,
            assignmentPolicy: 'RESOLVE_PER_OCCURRENCE',
            resourceAssignments: [],
            status: 'ACTIVE',
            approvalHoldExpiresAt: null,
            createdByStaffId: null,
            correlationId: 'corr-none',
          });
          scheduleRepo.seed(none);
          return none.id;
        })(),
        tenantId: TENANT,
      });

      expect(result.resourceAssignments).toEqual([]);
    });
  });

  it('returns a pending schedule with its approval-hold expiry', async () => {
    const pending = schedule('customer-a', TENANT, 'PENDING_APPROVAL');
    scheduleRepo.seed(pending);

    const result = await useCase.execute({
      scheduleId: pending.id,
      tenantId: TENANT,
      customerId: 'customer-a',
    });

    expect(result.status).toBe('PENDING_APPROVAL');
    expect(result.approvalHoldExpiresAt).toBe('2099-01-01T00:00:00.000Z');
  });

  it("throws not-found (never a forbidden error) for another customer's schedule", async () => {
    const foreign = schedule('customer-b');
    scheduleRepo.seed(foreign);

    await expect(
      useCase.execute({ scheduleId: foreign.id, tenantId: TENANT, customerId: 'customer-a' }),
    ).rejects.toBeInstanceOf(RecurringBookingScheduleNotFoundError);
  });

  it("throws not-found for another tenant's schedule", async () => {
    const otherTenant = schedule('customer-a', OTHER_TENANT);
    scheduleRepo.seed(otherTenant);

    await expect(
      useCase.execute({ scheduleId: otherTenant.id, tenantId: TENANT }),
    ).rejects.toBeInstanceOf(RecurringBookingScheduleNotFoundError);
  });

  it('throws not-found for an unknown id', async () => {
    await expect(
      useCase.execute({ scheduleId: 'does-not-exist', tenantId: TENANT }),
    ).rejects.toBeInstanceOf(RecurringBookingScheduleNotFoundError);
  });

  it("does not resolve a service name from another tenant's service", async () => {
    const own = schedule('customer-a');
    scheduleRepo.seed(own);
    const otherTenantServices = new InMemoryServiceRepository();
    await otherTenantServices.save(
      new ServiceBuilder().withId(SERVICE_ID).withTenantId(OTHER_TENANT).withName('Outro').build(),
    );
    const isolated = new GetRecurringBookingScheduleUseCase(
      scheduleRepo,
      otherTenantServices,
      resourceRepo,
      renewalService,
    );

    await expect(isolated.execute({ scheduleId: own.id, tenantId: TENANT })).rejects.toThrow(
      'Service service-1',
    );
  });
  it('reports renewable for an ended schedule, in the same shape as the list', async () => {
    const ended = new RecurringBookingScheduleBuilder()
      .withTenantId(TENANT)
      .withCustomerId('customer-a')
      .withServiceId(SERVICE_ID)
      .withTerm('2026-01-01', addDaysUTC(todayInTimezone('America/Sao_Paulo'), -5))
      .withStatus('ENDED')
      .build();
    scheduleRepo.seed(ended);

    const result = await useCase.execute({
      scheduleId: ended.id,
      tenantId: TENANT,
      customerId: 'customer-a',
    });

    expect(result.renewable).toBe(true);
  });
});
