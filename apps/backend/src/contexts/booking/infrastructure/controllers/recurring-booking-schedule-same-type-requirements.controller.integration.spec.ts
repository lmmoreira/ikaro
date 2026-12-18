import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  ScheduleClosureEntityBuilder,
  ServiceResourceRequirementEntityBuilder,
} from '../../../../test/builders/booking/index';
import { seedOccupiedBlockWithSpec } from '../../../../test/utils/seed-resource-occupancy';
import { ScheduleClosureEntity } from '../entities/schedule-closure.entity';
import { CustomerEntityBuilder } from '../../../../test/builders/customer/index';
import { StaffEntityBuilder } from '../../../../test/builders/staff';
import { StaffEntity } from '../../../staff/infrastructure/entities/staff.entity';
import { ResourceType } from '../../domain/resource.types';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { addDays, nextWeekday } from '../../../../test/utils/date-helpers';
import {
  createEquipmentResource,
  createSameTypeService,
  SameTypeService,
} from '../../../../test/utils/same-type-requirements-fixture';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { CustomerEntity } from '../../../customer/infrastructure/entities/customer.entity';
import { PlatformModule } from '../../../platform/platform.module';
import { ServiceEntity } from '../entities/service.entity';
import { ServiceResourceRequirementEntity } from '../entities/service-resource-requirement.entity';

const TEST_KEY = 'recur-same-type-key-booking-xxxxx'; // 33 chars
const CUSTOMER_ID = '20000000-0000-4000-8000-000000000a73';
const MANAGER_ID = '30000000-0000-4000-8000-000000000a73';
const STAFF_ID = '30000000-0000-4000-8000-000000000a74';

// Every schedule recurs on Tuesdays, four weeks: five occurrences, both ends included.
const STARTS_ON = nextWeekday(2);
const ENDS_ON = addDays(STARTS_ON, 28);

interface ScheduleAssignmentRow {
  resource_id: string;
  requirement_id: string | null;
}

// TD72 Story 3: a recurring schedule keyed by requirement. The service holds two requirements of
// one resource type (a lighting kit and a camera, both EQUIPMENT), which the shared fixture sets
// up (the configuration API accepts it since Story 4; this spec predates that).
describe('Recurring schedules — requirements of the same type (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let tenantId: string;
  let otherTenantId: string;
  let serviceCounter = 0;

  async function createTenant(slug: string): Promise<string> {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({
        name: slug,
        slug,
        adminEmail: `a@${slug}.test`,
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
      })
      .expect(201);
    return body.tenantId as string;
  }

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = TEST_KEY;
    ({ app, ds } = await createBookingIntegrationApp({ extraModules: [PlatformModule] }));
    const run = Date.now().toString(36);
    tenantId = await createTenant(`recurring-same-type-a-${run}`);
    otherTenantId = await createTenant(`recurring-same-type-b-${run}`);
    await ds
      .getRepository(StaffEntity)
      .save(
        new StaffEntityBuilder()
          .withTenantId(tenantId)
          .withId(STAFF_ID)
          .withEmail(`staff-${run}@recurring-same-type.test`)
          .withIsActive(true)
          .build(),
      );
    await ds
      .getRepository(CustomerEntity)
      .save(
        new CustomerEntityBuilder()
          .withTenantId(tenantId)
          .withId(CUSTOMER_ID)
          .withGoogleOAuthId(`sub-recurring-same-type-${run}`)
          .withEmail(`ana-${run}@recurring-same-type.test`)
          .withName('Ana Souza')
          .withPhone('+5531999999999')
          .build(),
      );
  });

  afterAll(async () => {
    delete process.env['PLATFORM_ADMIN_KEY'];
    await app.close();
  });

  // A recurrence-eligible, automatically confirmed service with two same-type requirements.
  async function seedService(
    forTenantId = tenantId,
    mode: 'AUTO_ANY' | 'CUSTOMER_CHOICE' = 'CUSTOMER_CHOICE',
  ): Promise<SameTypeService> {
    serviceCounter += 1;
    const fixture = await createSameTypeService(app, ds, {
      tenantId: forTenantId,
      actorId: MANAGER_ID,
      resourceCount: 2,
      mode,
      resourceNamePrefix: `Recurring ${serviceCounter}`,
    });
    await ds.getRepository(ServiceEntity).update(
      { tenantId: forTenantId, id: fixture.serviceId },
      {
        recurrenceEligible: true,
        defaultApprovalMode: 'AUTO_CONFIRM',
        bufferAfterMinutes: 0,
      },
    );
    return fixture;
  }

  // Two automatic same-type requirements over a pool of three resources.
  const createSameTypeThree = async (): Promise<SameTypeService> => {
    serviceCounter += 1;
    const fixture = await createSameTypeService(app, ds, {
      tenantId,
      actorId: MANAGER_ID,
      resourceCount: 3,
      mode: 'AUTO_ANY',
      resourceNamePrefix: `Recurring three ${serviceCounter}`,
    });
    await ds
      .getRepository(ServiceEntity)
      .update(
        { tenantId, id: fixture.serviceId },
        { recurrenceEligible: true, defaultApprovalMode: 'AUTO_CONFIRM', bufferAfterMinutes: 0 },
      );
    return fixture;
  };

  const requestSchedule = (
    serviceId: string,
    resourceSelections: unknown[],
    forTenantId = tenantId,
  ) =>
    request(app.getHttpServer())
      .post('/recurring-booking-schedules')
      .set(actorHeaders(forTenantId, CUSTOMER_ID, 'CUSTOMER'))
      .send({
        serviceId,
        recurrence: {
          frequency: 'WEEKLY',
          daysOfWeek: ['tuesday'],
          startTime: '10:00',
          durationMinutes: 60,
        },
        resourceSelections,
        startsOn: STARTS_ON,
        endsOn: ENDS_ON,
      });

  const storedPicks = (scheduleId: string) =>
    ds.query(
      `SELECT resource_id, requirement_id
         FROM booking.recurring_booking_schedule_resource_assignments
        WHERE tenant_id = $1 AND recurring_schedule_id = $2
        ORDER BY resource_id`,
      [tenantId, scheduleId],
    ) as Promise<ScheduleAssignmentRow[]>;

  const scheduleBookingIds = async (scheduleId: string): Promise<string[]> => {
    const rows: { id: string }[] = await ds.query(
      `SELECT id FROM booking.bookings WHERE tenant_id = $1 AND recurring_schedule_id = $2`,
      [tenantId, scheduleId],
    );
    return rows.map((row) => row.id);
  };

  // The live occupancy of a set of bookings, as (requirement, resource) pairs.
  const occupancyOf = async (
    bookingIds: string[],
  ): Promise<{ requirement_id: string; resource_id: string }[]> =>
    ds.query(
      `SELECT bla.requirement_id, ro.resource_id
         FROM booking.resource_occupancy ro
         JOIN booking.booking_line_resource_assignments bla
           ON bla.tenant_id = ro.tenant_id AND bla.id = ro.booking_line_resource_assignment_id
         JOIN booking.booking_lines bl
           ON bl.tenant_id = bla.tenant_id AND bl.line_id = bla.booking_line_id
        WHERE ro.tenant_id = $1 AND bl.booking_id = ANY($2)
        ORDER BY bla.requirement_id, ro.resource_id`,
      [tenantId, bookingIds],
    );

  it('stores each pick under the requirement it names and holds both resources in every occurrence, whatever order the picks arrive in', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();
    const [kitRequirement, cameraRequirement] = requirementIds;
    const [kitResource, cameraResource] = resourceIds;

    const { body } = await requestSchedule(serviceId, [
      { requirementId: cameraRequirement, resourceId: cameraResource },
      { requirementId: kitRequirement, resourceId: kitResource },
    ]).expect(201);

    expect(body.status).toBe('ACTIVE');
    const picks = await storedPicks(body.id);
    expect(picks).toEqual(
      expect.arrayContaining([
        { resource_id: kitResource, requirement_id: kitRequirement },
        { resource_id: cameraResource, requirement_id: cameraRequirement },
      ]),
    );
    expect(picks).toHaveLength(2);
    const bookingIds = await scheduleBookingIds(body.id);
    expect(bookingIds).toHaveLength(5);
    const held = await occupancyOf(bookingIds);
    expect(held.filter((row) => row.requirement_id === kitRequirement)).toHaveLength(5);
    expect(held.filter((row) => row.requirement_id === cameraRequirement)).toHaveLength(5);
    expect(
      held
        .filter((row) => row.requirement_id === kitRequirement)
        .every((r) => r.resource_id === kitResource),
    ).toBe(true);

    const read = await request(app.getHttpServer())
      .get(`/recurring-booking-schedules/${body.id}`)
      .set(actorHeaders(tenantId, CUSTOMER_ID, 'CUSTOMER'))
      .expect(200);
    expect(read.body.resourceAssignments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          requirementId: kitRequirement,
          requirementLabel: 'Lighting kit',
        }),
        expect.objectContaining({ requirementId: cameraRequirement, requirementLabel: 'Camera' }),
      ]),
    );
  });

  it('cancelling one occurrence releases both of its rows and leaves the others held', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();
    const { body } = await requestSchedule(serviceId, [
      { requirementId: requirementIds[0], resourceId: resourceIds[0] },
      { requirementId: requirementIds[1], resourceId: resourceIds[1] },
    ]).expect(201);
    const [victim, ...others] = await scheduleBookingIds(body.id);

    await request(app.getHttpServer())
      .patch(`/bookings/${victim}/cancel-admin`)
      .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'))
      .send({ reason: 'Equipamento indisponível nesta data' })
      .expect(200);

    expect(await occupancyOf([victim])).toEqual([]);
    expect(await occupancyOf(others)).toHaveLength(8);
  });

  it('refuses a pick by resource type, which two requirements make ambiguous, writing nothing', async () => {
    const { serviceId, resourceIds } = await seedService();

    const res = await requestSchedule(serviceId, [
      { resourceType: 'EQUIPMENT', resourceId: resourceIds[0] },
      { resourceType: 'EQUIPMENT', resourceId: resourceIds[1] },
    ]).expect(422);

    expect(res.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
    const [{ count }] = await ds.query(
      `SELECT count(*)::int AS count FROM booking.recurring_booking_schedules WHERE tenant_id = $1 AND service_id = $2`,
      [tenantId, serviceId],
    );
    expect(count).toBe(0);
  });

  it("refuses another tenant's requirement id, writing nothing", async () => {
    const { serviceId, resourceIds } = await seedService();
    const foreign = await seedService(otherTenantId);

    const res = await requestSchedule(serviceId, [
      { requirementId: foreign.requirementIds[0], resourceId: resourceIds[0] },
      { requirementId: foreign.requirementIds[1], resourceId: resourceIds[1] },
    ]).expect(422);

    expect(res.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
  });

  it('refuses a requirement id that no service holds', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();

    const res = await requestSchedule(serviceId, [
      { requirementId: uuidv7(), resourceId: resourceIds[0] },
      { requirementId: requirementIds[1], resourceId: resourceIds[1] },
    ]).expect(422);

    expect(res.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
  });

  it('names the requirement that has no pick', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();

    const res = await requestSchedule(serviceId, [
      { requirementId: requirementIds[0], resourceId: resourceIds[0] },
    ]).expect(422);

    expect(res.body.code).toBe('BOOKING_RESOURCE_SELECTION_REQUIRED');
    expect(JSON.stringify(res.body)).toContain('Camera');
  });

  it('keeps the pick of a requirement the editor sends back and nulls the pick of one it removes', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();
    const { body } = await requestSchedule(serviceId, [
      { requirementId: requirementIds[0], resourceId: resourceIds[0] },
      { requirementId: requirementIds[1], resourceId: resourceIds[1] },
    ]).expect(201);

    // The editor sends the first requirement back by id (renamed) and drops the camera.
    await request(app.getHttpServer())
      .patch(`/services/${serviceId}/resource-requirements`)
      .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'))
      .send({
        resourceRequirements: [
          {
            id: requirementIds[0],
            type: 'EQUIPMENT',
            selectionMode: 'CUSTOMER_CHOICE',
            resourcePoolIds: resourceIds,
            requiredQuantity: 1,
            label: 'Lighting kit (renamed)',
          },
        ],
      })
      .expect(200);

    const picks = await storedPicks(body.id);
    expect(picks).toEqual(
      expect.arrayContaining([
        { resource_id: resourceIds[0], requirement_id: requirementIds[0] },
        { resource_id: resourceIds[1], requirement_id: null },
      ]),
    );
    const [{ tenant_id: stillThere }] = await ds.query(
      `SELECT tenant_id FROM booking.recurring_booking_schedule_resource_assignments
        WHERE recurring_schedule_id = $1 AND resource_id = $2`,
      [body.id, resourceIds[1]],
    );
    expect(stillThere).toBe(tenantId);
  });

  it('lets the database refuse a second pick of one requirement in a schedule', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();
    const { body } = await requestSchedule(serviceId, [
      { requirementId: requirementIds[0], resourceId: resourceIds[0] },
      { requirementId: requirementIds[1], resourceId: resourceIds[1] },
    ]).expect(201);

    await expect(
      ds.query(
        `UPDATE booking.recurring_booking_schedule_resource_assignments
            SET requirement_id = $3
          WHERE tenant_id = $1 AND recurring_schedule_id = $2 AND resource_id = $4`,
        [tenantId, body.id, requirementIds[0], resourceIds[1]],
      ),
    ).rejects.toThrow(/UQ_booking_rbs_resource_assignments_requirement/);
  });

  it('plans two automatic requirements that share a pool onto distinct resources in every occurrence', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService(tenantId, 'AUTO_ANY');

    const { body } = await requestSchedule(serviceId, []).expect(201);

    expect(body.status).toBe('ACTIVE');
    const held = await occupancyOf(await scheduleBookingIds(body.id));
    expect(held).toHaveLength(10);
    for (const requirementId of requirementIds) {
      expect(held.filter((row) => row.requirement_id === requirementId)).toHaveLength(5);
    }
    expect(new Set(held.map((row) => row.resource_id))).toEqual(new Set(resourceIds));
  });

  describe('approval of a pending request (TD72)', () => {
    const decide = (scheduleId: string, action: 'approve' | 'reject') =>
      request(app.getHttpServer())
        .post(`/recurring-booking-schedules/${scheduleId}/${action}`)
        .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'));

    async function pendingRequest() {
      const fixture = await seedService();
      await ds
        .getRepository(ServiceEntity)
        .update({ tenantId, id: fixture.serviceId }, { defaultApprovalMode: 'MANUAL_APPROVAL' });
      const { body } = await requestSchedule(fixture.serviceId, [
        { requirementId: fixture.requirementIds[0], resourceId: fixture.resourceIds[0] },
        { requirementId: fixture.requirementIds[1], resourceId: fixture.resourceIds[1] },
      ]).expect(201);
      expect(body.status).toBe('PENDING_APPROVAL');
      return { ...fixture, scheduleId: body.id as string };
    }

    it('replays each stored pick under its own requirement', async () => {
      const { scheduleId, requirementIds, resourceIds } = await pendingRequest();

      await decide(scheduleId, 'approve').expect(200);

      const held = await occupancyOf(await scheduleBookingIds(scheduleId));
      expect(held).toHaveLength(10);
      expect(
        new Set(
          held.filter((r) => r.requirement_id === requirementIds[0]).map((r) => r.resource_id),
        ),
      ).toEqual(new Set([resourceIds[0]]));
      expect(
        new Set(
          held.filter((r) => r.requirement_id === requirementIds[1]).map((r) => r.resource_id),
        ),
      ).toEqual(new Set([resourceIds[1]]));
    });

    it('refuses the approval, holding nothing, when a requirement was replaced by a new one of the same type', async () => {
      const { scheduleId, serviceId, requirementIds, resourceIds } = await pendingRequest();
      // The editor cannot yet save two same-type requirements (Story 4), so the swap is made on the
      // rows: the camera requirement goes and a new Tripod requirement of the same type takes its place.
      await ds.query(
        `DELETE FROM booking.service_resource_requirements WHERE tenant_id = $1 AND id = $2`,
        [tenantId, requirementIds[1]],
      );
      const tripod = uuidv7();
      await ds
        .getRepository(ServiceResourceRequirementEntity)
        .insert(
          new ServiceResourceRequirementEntityBuilder()
            .withId(tripod)
            .withTenantId(tenantId)
            .withServiceId(serviceId)
            .withResourceType(ResourceType.EQUIPMENT)
            .withSelectionMode('CUSTOMER_CHOICE')
            .withRequiredQuantity(1)
            .withLabel('Tripod')
            .withPosition(1)
            .build(),
        );
      for (const resourceId of resourceIds) {
        await ds.query(
          `INSERT INTO booking.service_resource_requirement_pool (tenant_id, requirement_id, resource_id) VALUES ($1, $2, $3)`,
          [tenantId, tripod, resourceId],
        );
      }

      const res = await decide(scheduleId, 'approve').expect(422);

      // The camera's resource is not handed to the new Tripod requirement just because both are equipment.
      expect(res.body.code).toBe('BOOKING_RESOURCE_SELECTION_REQUIRED');
      expect(JSON.stringify(res.body)).toContain('Tripod');
      expect(await scheduleBookingIds(scheduleId)).toHaveLength(0);
    });

    it('refuses the approval, holding nothing, when the requirement of a pick was retyped', async () => {
      const { scheduleId, serviceId, requirementIds } = await pendingRequest();
      const { body: room } = await request(app.getHttpServer())
        .post('/resources')
        .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'))
        .send({ type: 'ROOM', name: `Retyped room ${serviceCounter}` })
        .expect(201);
      await request(app.getHttpServer())
        .patch(`/services/${serviceId}/resource-requirements`)
        .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'))
        .send({
          resourceRequirements: [
            {
              id: requirementIds[0],
              type: 'ROOM',
              selectionMode: 'CUSTOMER_CHOICE',
              resourcePoolIds: [room.id],
              requiredQuantity: 1,
              label: 'Lighting kit',
            },
          ],
        })
        .expect(200);
      const [kept] = await ds.query(
        `SELECT id, resource_type FROM booking.service_resource_requirements WHERE tenant_id = $1 AND id = $2`,
        [tenantId, requirementIds[0]],
      );
      expect(kept).toEqual({ id: requirementIds[0], resource_type: 'ROOM' });

      const res = await decide(scheduleId, 'approve');

      expect(res.status).toBe(422);
      expect(await scheduleBookingIds(scheduleId)).toHaveLength(0);
    });

    it('approves with the remaining pick when the other requirement was removed', async () => {
      const { scheduleId, serviceId, requirementIds, resourceIds } = await pendingRequest();
      await request(app.getHttpServer())
        .patch(`/services/${serviceId}/resource-requirements`)
        .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'))
        .send({
          resourceRequirements: [
            {
              id: requirementIds[0],
              type: 'EQUIPMENT',
              selectionMode: 'CUSTOMER_CHOICE',
              resourcePoolIds: resourceIds,
              requiredQuantity: 1,
              label: 'Lighting kit',
            },
          ],
        })
        .expect(200);

      await decide(scheduleId, 'approve').expect(200);

      const held = await occupancyOf(await scheduleBookingIds(scheduleId));
      expect(held).toHaveLength(5);
      expect(held.every((r) => r.requirement_id === requirementIds[0])).toBe(true);
    });
  });

  it('lets staff request on behalf of a customer with the same id picks', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();

    const { body } = await request(app.getHttpServer())
      .post('/recurring-booking-schedules')
      .set(actorHeaders(tenantId, STAFF_ID, 'STAFF'))
      .send({
        serviceId,
        customerId: CUSTOMER_ID,
        recurrence: {
          frequency: 'WEEKLY',
          daysOfWeek: ['tuesday'],
          startTime: '10:00',
          durationMinutes: 60,
        },
        resourceSelections: [
          { requirementId: requirementIds[1], resourceId: resourceIds[1] },
          { requirementId: requirementIds[0], resourceId: resourceIds[0] },
        ],
        startsOn: STARTS_ON,
        endsOn: ENDS_ON,
      })
      .expect(201);

    expect(body.status).toBe('ACTIVE');
    expect(await storedPicks(body.id)).toEqual(
      expect.arrayContaining([
        { resource_id: resourceIds[0], requirement_id: requirementIds[0] },
        { resource_id: resourceIds[1], requirement_id: requirementIds[1] },
      ]),
    );
  });

  it('accepts the legacy resource-type pick while the type names exactly one requirement', async () => {
    const { serviceId, requirementIds, resourceIds } = await seedService();
    await request(app.getHttpServer())
      .patch(`/services/${serviceId}/resource-requirements`)
      .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'))
      .send({
        resourceRequirements: [
          {
            id: requirementIds[0],
            type: 'EQUIPMENT',
            selectionMode: 'CUSTOMER_CHOICE',
            resourcePoolIds: resourceIds,
            requiredQuantity: 1,
            label: 'Lighting kit',
          },
        ],
      })
      .expect(200);

    const { body } = await requestSchedule(serviceId, [
      { resourceType: 'EQUIPMENT', resourceId: resourceIds[0] },
    ]).expect(201);

    expect(await storedPicks(body.id)).toEqual([
      { resource_id: resourceIds[0], requirement_id: requirementIds[0] },
    ]);
  });

  it('serves three automatic requirements whose pools overlap, which a first-fit pass refuses', async () => {
    // Pools {A,B}, {A,C}, {A,C}: giving A to the first requirement leaves one unit for two.
    const { serviceId, requirementIds, resourceIds } = await seedService(tenantId, 'AUTO_ANY');
    const [a, b] = resourceIds;
    const c = await createEquipmentResource(
      app,
      tenantId,
      MANAGER_ID,
      `Recurring C ${serviceCounter}`,
    );
    const thirdRequirement = uuidv7();
    await ds
      .getRepository(ServiceResourceRequirementEntity)
      .insert(
        new ServiceResourceRequirementEntityBuilder()
          .withId(thirdRequirement)
          .withTenantId(tenantId)
          .withServiceId(serviceId)
          .withResourceType(ResourceType.EQUIPMENT)
          .withSelectionMode('AUTO_ANY')
          .withRequiredQuantity(1)
          .withLabel('Tripod')
          .withPosition(2)
          .build(),
      );
    await ds.query(
      `DELETE FROM booking.service_resource_requirement_pool WHERE tenant_id = $1 AND requirement_id = $2 AND resource_id = $3`,
      [tenantId, requirementIds[1], b],
    );
    for (const [requirementId, resourceId] of [
      [requirementIds[1], c],
      [thirdRequirement, a],
      [thirdRequirement, c],
    ]) {
      await ds.query(
        `INSERT INTO booking.service_resource_requirement_pool (tenant_id, requirement_id, resource_id) VALUES ($1, $2, $3)`,
        [tenantId, requirementId, resourceId],
      );
    }

    const { body } = await requestSchedule(serviceId, []).expect(201);

    expect(body.status).toBe('ACTIVE');
    const held = await occupancyOf(await scheduleBookingIds(body.id));
    expect(held).toHaveLength(15);
    for (const requirementId of [...requirementIds, thirdRequirement]) {
      expect(held.filter((row) => row.requirement_id === requirementId)).toHaveLength(5);
    }
    expect(new Set(held.map((row) => row.resource_id))).toEqual(new Set([a, b, c]));
  });

  // What the business expects when one occurrence of the term cannot be served: the whole request
  // is refused with 409 BOOKING_RECURRING_SCHEDULE_CONFLICT listing every occurrence that failed,
  // nothing is written and nothing is held (UC-070 step 2, UC-071).
  describe('an occurrence the term cannot serve (TD72)', () => {
    const occurrenceStart = (index: number) =>
      new Date(`${addDays(STARTS_ON, 7 * index)}T13:00:00.000Z`);

    // Another booking holds `resourceId` for an hour from `startsAt`.
    // Another booking holds `resourceId` from `minutesBefore` before the occurrence until
    // `minutesAfter` after its start (default: the whole occurrence).
    const occupy = (resourceId: string, startsAt: Date, minutesBefore = 0, minutesAfter = 60) =>
      seedOccupiedBlockWithSpec(ds, tenantId, resourceId, {
        resourceType: ResourceType.EQUIPMENT,
        lockState: 'COMMITTED',
        startsAt: new Date(startsAt.getTime() - minutesBefore * 60_000),
        endsAt: new Date(startsAt.getTime() + minutesAfter * 60_000),
      });

    const scheduleCount = async (serviceId: string): Promise<number> => {
      const [{ count }] = await ds.query(
        `SELECT count(*)::int AS count FROM booking.recurring_booking_schedules WHERE tenant_id = $1 AND service_id = $2`,
        [tenantId, serviceId],
      );
      return count;
    };

    const heldBy = async (resourceIds: string[]): Promise<number> => {
      const [{ count }] = await ds.query(
        `SELECT count(*)::int AS count FROM booking.resource_occupancy ro
          JOIN booking.booking_line_resource_assignments bla
            ON bla.tenant_id = ro.tenant_id AND bla.id = ro.booking_line_resource_assignment_id
          JOIN booking.bookings b ON b.tenant_id = bla.tenant_id AND b.id = (
            SELECT bl.booking_id FROM booking.booking_lines bl
             WHERE bl.tenant_id = bla.tenant_id AND bl.line_id = bla.booking_line_id)
         WHERE ro.tenant_id = $1 AND ro.resource_id = ANY($2) AND b.recurring_schedule_id IS NOT NULL`,
        [tenantId, resourceIds],
      );
      return count;
    };

    const expectOneConflict = (body: { code: string; conflicts: unknown[] }, index: number) => {
      expect(body.code).toBe('BOOKING_RECURRING_SCHEDULE_CONFLICT');
      expect(body.conflicts).toEqual([
        { occurrenceStart: occurrenceStart(index).toISOString(), reason: 'OCCUPIED' },
      ]);
    };

    it('refuses the whole term, holding nothing, when the lighting kit the customer picked is busy in one occurrence', async () => {
      const { serviceId, requirementIds, resourceIds } = await seedService();
      await occupy(resourceIds[0], occurrenceStart(2));

      const res = await requestSchedule(serviceId, [
        { requirementId: requirementIds[0], resourceId: resourceIds[0] },
        { requirementId: requirementIds[1], resourceId: resourceIds[1] },
      ]).expect(409);

      expectOneConflict(res.body, 2);
      expect(await scheduleCount(serviceId)).toBe(0);
      expect(await heldBy(resourceIds)).toBe(0);
    });

    it('refuses the whole term when the camera, the second equipment, is the busy one, and the free kit is not held', async () => {
      const { serviceId, requirementIds, resourceIds } = await seedService();
      await occupy(resourceIds[1], occurrenceStart(3));

      const res = await requestSchedule(serviceId, [
        { requirementId: requirementIds[0], resourceId: resourceIds[0] },
        { requirementId: requirementIds[1], resourceId: resourceIds[1] },
      ]).expect(409);

      expectOneConflict(res.body, 3);
      expect(await scheduleCount(serviceId)).toBe(0);
      expect(await heldBy([resourceIds[0]])).toBe(0);
    });

    it('treats a block that only overlaps the start of one occurrence as a conflict', async () => {
      const { serviceId, requirementIds, resourceIds } = await seedService();
      await occupy(resourceIds[1], occurrenceStart(1), 30, 10);

      const res = await requestSchedule(serviceId, [
        { requirementId: requirementIds[0], resourceId: resourceIds[0] },
        { requirementId: requirementIds[1], resourceId: resourceIds[1] },
      ]).expect(409);

      expectOneConflict(res.body, 1);
    });

    it('does not mind a busy resource the customer did not pick', async () => {
      const { serviceId, requirementIds, resourceIds } = await seedService();
      const spare = await createEquipmentResource(
        app,
        tenantId,
        MANAGER_ID,
        `Spare ${serviceCounter}`,
      );
      await occupy(spare, occurrenceStart(2));

      await requestSchedule(serviceId, [
        { requirementId: requirementIds[0], resourceId: resourceIds[0] },
        { requirementId: requirementIds[1], resourceId: resourceIds[1] },
      ]).expect(201);
    });

    it('refuses an occurrence of two automatic requirements when only one of their two resources is free, and lists that occurrence alone', async () => {
      const { serviceId, resourceIds } = await seedService(tenantId, 'AUTO_ANY');
      await occupy(resourceIds[0], occurrenceStart(2));

      const res = await requestSchedule(serviceId, []).expect(409);

      expectOneConflict(res.body, 2);
      expect(await scheduleCount(serviceId)).toBe(0);
      expect(await heldBy(resourceIds)).toBe(0);
    });

    it('accepts the term while a third equipment covers the busy one, and that occurrence holds the two free resources', async () => {
      const { serviceId, requirementIds, resourceIds } = await createSameTypeThree();
      await occupy(resourceIds[0], occurrenceStart(2));

      const { body } = await requestSchedule(serviceId, []).expect(201);

      expect(body.status).toBe('ACTIVE');
      const bookingIds = await scheduleBookingIds(body.id);
      const [third] = await ds.query(
        `SELECT id FROM booking.bookings WHERE tenant_id = $1 AND recurring_schedule_id = $2 AND scheduled_at = $3`,
        [tenantId, body.id, occurrenceStart(2)],
      );
      const held = await occupancyOf([third.id]);
      expect(held.map((row) => row.resource_id).sort()).toEqual(
        [resourceIds[1], resourceIds[2]].sort(),
      );
      expect(new Set(held.map((row) => row.requirement_id))).toEqual(new Set(requirementIds));
      expect(bookingIds).toHaveLength(5);
    });

    it('lists a busy occurrence and a closed day together, ordered by date', async () => {
      const { serviceId, requirementIds, resourceIds } = await seedService();
      await occupy(resourceIds[0], occurrenceStart(1));
      const closedDate = addDays(STARTS_ON, 28);
      await ds
        .getRepository(ScheduleClosureEntity)
        .save(
          new ScheduleClosureEntityBuilder().withTenantId(tenantId).withDate(closedDate).build(),
        );
      try {
        const res = await requestSchedule(serviceId, [
          { requirementId: requirementIds[0], resourceId: resourceIds[0] },
          { requirementId: requirementIds[1], resourceId: resourceIds[1] },
        ]).expect(409);

        expect(res.body.conflicts).toEqual([
          { occurrenceStart: occurrenceStart(1).toISOString(), reason: 'OCCUPIED' },
          { occurrenceStart: occurrenceStart(4).toISOString(), reason: 'CLOSED' },
        ]);
        expect(await scheduleCount(serviceId)).toBe(0);
      } finally {
        await ds.getRepository(ScheduleClosureEntity).delete({ tenantId, date: closedDate });
      }
    });

    it('refuses the approval, booking and holding nothing, when a picked resource got busy while the request waited', async () => {
      const fixture = await seedService();
      await ds
        .getRepository(ServiceEntity)
        .update({ tenantId, id: fixture.serviceId }, { defaultApprovalMode: 'MANUAL_APPROVAL' });
      const { body } = await requestSchedule(fixture.serviceId, [
        { requirementId: fixture.requirementIds[0], resourceId: fixture.resourceIds[0] },
        { requirementId: fixture.requirementIds[1], resourceId: fixture.resourceIds[1] },
      ]).expect(201);
      await occupy(fixture.resourceIds[1], occurrenceStart(2));

      const res = await request(app.getHttpServer())
        .post(`/recurring-booking-schedules/${body.id}/approve`)
        .set(actorHeaders(tenantId, MANAGER_ID, 'MANAGER'))
        .expect(409);

      expectOneConflict(res.body, 2);
      expect(await scheduleBookingIds(body.id)).toHaveLength(0);
      expect(await heldBy(fixture.resourceIds)).toBe(0);
      const [{ status }] = await ds.query(
        `SELECT status FROM booking.recurring_booking_schedules WHERE tenant_id = $1 AND id = $2`,
        [tenantId, body.id],
      );
      expect(status).toBe('PENDING_APPROVAL');
    });
  });
});
