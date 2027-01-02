// @tier standard

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { nextWeekday } from '../../../../test/utils/date-helpers';
import { createEquipmentResource } from '../../../../test/utils/same-type-requirements-fixture';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { PlatformModule } from '../../../platform/platform.module';

const TEST_KEY = 'booking-integ-test-key-same-type-cfg-x'; // 36+ chars
const ACTOR_ID = '20000000-0000-4000-8000-000000000a73';

interface RequirementBody {
  id?: string;
  label?: string | null;
  type: string;
  selectionMode: string;
  resourcePoolIds?: string[];
  requiredQuantity?: number;
}

// TD72 Story 4: the service configuration API accepts several requirements of one resource type,
// flat and inside a leg, and refuses the shapes that cannot work. Every rejection names its row.
describe('Same-type requirements — service configuration (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let tenantAId: string;
  let tenantBId: string;
  let tenantAEquipment: string[];
  let tenantBEquipment: string[];

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = TEST_KEY;
    ({ app, ds } = await createBookingIntegrationApp({ extraModules: [PlatformModule] }));
    const run = Date.now().toString(36);
    tenantAId = await createTenant(
      'Same Type Cfg A',
      `same-type-cfg-a-${run}`,
      `a-${run}@cfg.test`,
    );
    tenantBId = await createTenant(
      'Same Type Cfg B',
      `same-type-cfg-b-${run}`,
      `b-${run}@cfg.test`,
    );
    tenantAEquipment = await createEquipment(tenantAId, 3, 'A');
    tenantBEquipment = await createEquipment(tenantBId, 1, 'B');
  });

  afterAll(async () => {
    delete process.env['PLATFORM_ADMIN_KEY'];
    await app.close();
  });

  async function createTenant(name: string, slug: string, adminEmail: string): Promise<string> {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({ name, slug, adminEmail, country_code: 'BR', registrationId: TEST_REGISTRATION_ID })
      .expect(201);
    return body.tenantId as string;
  }

  async function createEquipment(tenantId: string, count: number, prefix: string) {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      ids.push(await createEquipmentResource(app, tenantId, ACTOR_ID, `${prefix}-eq-${index}`));
    }
    return ids;
  }

  async function createService(tenantId: string): Promise<string> {
    const { body } = await request(app.getHttpServer())
      .post('/services')
      .set(actorHeaders(tenantId, ACTOR_ID))
      .send({
        name: 'Photo session',
        description: 'Lighting kit and camera',
        priceAmount: 100,
        durationMinutes: 30,
        loyaltyPointsValue: 5,
        requiresPickupAddress: false,
      })
      .expect(201);
    return body.id as string;
  }

  const saveFlat = (tenantId: string, serviceId: string, resourceRequirements: RequirementBody[]) =>
    request(app.getHttpServer())
      .patch(`/services/${serviceId}/resource-requirements`)
      .set(actorHeaders(tenantId, ACTOR_ID))
      .send({ resourceRequirements });

  const saveLegs = (tenantId: string, serviceId: string, legs: unknown[]) =>
    request(app.getHttpServer())
      .put(`/services/${serviceId}/legs`)
      .set(actorHeaders(tenantId, ACTOR_ID))
      .send({ legs });

  const readService = (tenantId: string, serviceId: string) =>
    request(app.getHttpServer())
      .get(`/services/${serviceId}`)
      .set(actorHeaders(tenantId, ACTOR_ID));

  const kitAndCamera = (): RequirementBody[] => [
    {
      type: 'EQUIPMENT',
      selectionMode: 'AUTO_ANY',
      label: 'Lighting kit',
      resourcePoolIds: tenantAEquipment.slice(0, 2),
    },
    {
      type: 'EQUIPMENT',
      selectionMode: 'AUTO_ANY',
      label: 'Camera',
      resourcePoolIds: tenantAEquipment.slice(1, 3),
    },
  ];

  it('saves two same-type requirements, keeps ids and order on a resave and on a reload, and activates', async () => {
    const serviceId = await createService(tenantAId);

    const saved = await saveFlat(tenantAId, serviceId, kitAndCamera()).expect(200);
    const ids = (saved.body.resourceRequirements as { id: string }[]).map((r) => r.id);
    expect(new Set(ids).size).toBe(2);

    const resaved = await saveFlat(
      tenantAId,
      serviceId,
      kitAndCamera().map((item, index) => ({ ...item, id: ids[index] })),
    ).expect(200);
    expect((resaved.body.resourceRequirements as { id: string }[]).map((r) => r.id)).toEqual(ids);

    const reloaded = await readService(tenantAId, serviceId).expect(200);
    expect(
      (reloaded.body.resourceRequirements as { id: string; label: string }[]).map((r) => [
        r.id,
        r.label,
      ]),
    ).toEqual([
      [ids[0], 'Lighting kit'],
      [ids[1], 'Camera'],
    ]);
    await request(app.getHttpServer())
      .patch(`/services/${serviceId}/activate`)
      .set(actorHeaders(tenantAId, ACTOR_ID))
      .expect(200);
  });

  it('refuses an id-less resend of a service that holds two requirements of the type, and persists nothing', async () => {
    const serviceId = await createService(tenantAId);
    const saved = await saveFlat(tenantAId, serviceId, kitAndCamera()).expect(200);
    const before = saved.body.resourceRequirements as { id: string }[];

    const refused = await saveFlat(tenantAId, serviceId, [
      { type: 'EQUIPMENT', selectionMode: 'AUTO_ANY' },
    ]);

    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('BOOKING_SERVICE_RESOURCE_REQUIREMENT_ID_REQUIRED');
    expect(refused.body.field).toBe('resourceRequirements.0.id');
    const after = await readService(tenantAId, serviceId).expect(200);
    expect((after.body.resourceRequirements as { id: string }[]).map((r) => r.id)).toEqual(
      before.map((r) => r.id),
    );
  });

  it('saves a service the old way (one requirement per type, no label) unchanged', async () => {
    const serviceId = await createService(tenantAId);

    const saved = await saveFlat(tenantAId, serviceId, [
      { type: 'EQUIPMENT', selectionMode: 'AUTO_ANY' },
    ]).expect(200);

    expect(saved.body.resourceRequirements).toHaveLength(1);
    expect(saved.body.resourceRequirements[0].label).toBeNull();
  });

  it('saves two same-type requirements inside a leg and names the leg on a rejection', async () => {
    const serviceId = await createService(tenantAId);
    const leg = (legIndex: number, labels: (string | null)[]) => ({
      legIndex,
      name: `Leg ${legIndex}`,
      durationMinutes: 30,
      resourceRequirements: labels.map((label) => ({
        type: 'EQUIPMENT',
        selectionMode: 'AUTO_ANY',
        label,
        resourcePoolIds: tenantAEquipment,
      })),
    });

    const saved = await saveLegs(tenantAId, serviceId, [
      leg(0, ['Kit']),
      leg(1, ['Kit', 'Camera']),
    ]).expect(200);
    const savedLegs = saved.body.legs as {
      id: string;
      legIndex: number;
      resourceRequirements: { id: string; label: string }[];
    }[];
    const pairs = (legs: typeof savedLegs) =>
      legs.map((l) => [l.legIndex, l.resourceRequirements.map((r) => [r.id, r.label])]);
    expect(new Set(savedLegs[1].resourceRequirements.map((r) => r.id)).size).toBe(2);

    const resaved = await saveLegs(
      tenantAId,
      serviceId,
      savedLegs.map((saved) => ({
        ...leg(
          saved.legIndex,
          saved.resourceRequirements.map((r) => r.label),
        ),
        id: saved.id,
        resourceRequirements: saved.resourceRequirements.map((r) => ({
          id: r.id,
          type: 'EQUIPMENT',
          selectionMode: 'AUTO_ANY',
          label: r.label,
          resourcePoolIds: tenantAEquipment,
        })),
      })),
    ).expect(200);
    const reloaded = await readService(tenantAId, serviceId).expect(200);
    expect(pairs(resaved.body.legs)).toEqual(pairs(savedLegs));
    expect(pairs(reloaded.body.legs)).toEqual(pairs(savedLegs));
    expect(savedLegs[1].resourceRequirements.map((r) => r.label)).toEqual(['Kit', 'Camera']);

    const freshService = await createService(tenantAId);
    const refused = await saveLegs(tenantAId, freshService, [
      leg(1, ['Kit', null]),
      leg(0, ['Kit']),
    ]);

    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED');
    expect(refused.body.field).toBe('legs.1.resourceRequirements.1.label');
  });

  describe('refusals, each with its own code and the field of the row', () => {
    const equipment = (extra: Partial<RequirementBody> = {}): RequirementBody => ({
      type: 'EQUIPMENT',
      selectionMode: 'AUTO_ANY',
      ...extra,
    });

    it.each([
      [
        'a repeated type without labels',
        () => [equipment({ label: 'Kit' }), equipment()],
        'LABEL_REQUIRED',
        'resourceRequirements.1.label',
      ],
      [
        'the same label in another case',
        () => [equipment({ label: 'Kit' }), equipment({ label: ' kit ' })],
        'LABEL_DUPLICATE',
        'resourceRequirements.1.label',
      ],
      [
        'a fifth requirement of one type',
        () => ['a', 'b', 'c', 'd', 'e'].map((label) => equipment({ label })),
        'TYPE_LIMIT_EXCEEDED',
        'resourceRequirements.4.type',
      ],
      [
        'quantities adding up to more than 8',
        () => [
          equipment({ label: 'a', requiredQuantity: 3, resourcePoolIds: tenantAEquipment }),
          { type: 'STAFF', selectionMode: 'AUTO_ANY', requiredQuantity: 6 },
        ],
        'UNIT_LIMIT_EXCEEDED',
        'resourceRequirements.1.requiredQuantity',
      ],
      [
        'a second LOCATION requirement',
        () => [
          { type: 'LOCATION', selectionMode: 'AUTO_ANY', label: 'A' },
          { type: 'LOCATION', selectionMode: 'AUTO_ANY', label: 'B' },
        ],
        'LOCATION_NOT_REPEATABLE',
        'resourceRequirements.1.type',
      ],
      [
        'two requirements that need the same single resource',
        () => [
          equipment({ label: 'a', resourcePoolIds: [tenantAEquipment[0]] }),
          equipment({ label: 'b', resourcePoolIds: [tenantAEquipment[0]] }),
          equipment({ label: 'c', resourcePoolIds: [tenantAEquipment[1], tenantAEquipment[2]] }),
        ],
        'COMBINED_DEMAND_UNSATISFIABLE',
        'resourceRequirements.1.requiredQuantity',
      ],
    ])('%s', async (_name, body, code, field) => {
      const serviceId = await createService(tenantAId);

      const refused = await saveFlat(tenantAId, serviceId, body());

      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe(`BOOKING_SERVICE_RESOURCE_REQUIREMENT_${code}`);
      expect(refused.body.field).toBe(field);
      const after = await readService(tenantAId, serviceId).expect(200);
      expect(after.body.resourceRequirements).toHaveLength(0);
    });
  });

  describe('refusals inside a leg name the leg by its legIndex', () => {
    const equipmentLeg = (legIndex: number, rows: Partial<RequirementBody>[]) => ({
      legIndex,
      name: `Leg ${legIndex}`,
      durationMinutes: 30,
      resourceRequirements: rows.map((row) => ({
        type: 'EQUIPMENT',
        selectionMode: 'AUTO_ANY',
        ...row,
      })),
    });

    it.each([
      [
        'the same label twice',
        () => [{ label: 'Kit' }, { label: 'KIT' }],
        'LABEL_DUPLICATE',
        'legs.1.resourceRequirements.1.label',
      ],
      [
        'quantities adding up to more than 8',
        () => [
          { label: 'a', requiredQuantity: 3, resourcePoolIds: tenantAEquipment },
          { label: 'b', requiredQuantity: 6, resourcePoolIds: tenantAEquipment },
        ],
        'UNIT_LIMIT_EXCEEDED',
        'legs.1.resourceRequirements.1.requiredQuantity',
      ],
      [
        'two requirements that need the same single resource',
        () => [
          { label: 'a', resourcePoolIds: [tenantAEquipment[0]] },
          { label: 'b', resourcePoolIds: [tenantAEquipment[0]] },
        ],
        'COMBINED_DEMAND_UNSATISFIABLE',
        'legs.1.resourceRequirements.1.requiredQuantity',
      ],
    ])('%s', async (_name, rows, code, field) => {
      const serviceId = await createService(tenantAId);

      const refused = await saveLegs(tenantAId, serviceId, [
        equipmentLeg(1, rows()),
        equipmentLeg(0, [{ label: 'Only', resourcePoolIds: tenantAEquipment }]),
      ]);

      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe(`BOOKING_SERVICE_RESOURCE_REQUIREMENT_${code}`);
      expect(refused.body.field).toBe(field);
    });
  });

  describe('tenant isolation', () => {
    it("refuses a pool that names another tenant's resource and never touches another tenant's service", async () => {
      const serviceB = await createService(tenantBId);
      const serviceA = await createService(tenantAId);

      const foreignPool = await saveFlat(tenantBId, serviceB, [
        { type: 'EQUIPMENT', selectionMode: 'AUTO_ANY', resourcePoolIds: [tenantAEquipment[0]] },
      ]);
      const crossTenant = await saveFlat(tenantBId, serviceA, [
        {
          type: 'EQUIPMENT',
          selectionMode: 'AUTO_ANY',
          resourcePoolIds: [tenantBEquipment[0]],
        },
      ]);

      expect(foreignPool.status).toBe(422);
      expect(foreignPool.body.code).toBe('BOOKING_SERVICE_RESOURCE_REQUIREMENT_INVALID');
      expect(foreignPool.body.field).toBe('resourcePoolIds');
      expect(crossTenant.status).toBe(404);
    });
  });

  it('a service configured through the API is offered and booked end to end, one resource per requirement', async () => {
    const serviceId = await createService(tenantAId);
    const equipment = await createEquipment(tenantAId, 2, 'E2E');
    const saved = await saveFlat(tenantAId, serviceId, [
      { type: 'EQUIPMENT', selectionMode: 'AUTO_ANY', label: 'Kit', resourcePoolIds: equipment },
      { type: 'EQUIPMENT', selectionMode: 'AUTO_ANY', label: 'Camera', resourcePoolIds: equipment },
    ]).expect(200);
    const requirementIds = (saved.body.resourceRequirements as { id: string }[]).map((r) => r.id);
    const scheduledAt = `${nextWeekday(3, 5)}T13:00:00.000Z`;
    const guest = {
      'x-tenant-id': tenantAId,
      'x-correlation-id': '01980000-0000-7000-8000-0000000000e2',
    };

    const slots = await request(app.getHttpServer())
      .get(`/schedule/availability?date=${scheduledAt.slice(0, 10)}&serviceIds=${serviceId}`)
      .set(guest)
      .expect(200);
    expect(
      (slots.body.slots as { startsAt: string }[]).some(
        (slot) => new Date(slot.startsAt).getTime() === new Date(scheduledAt).getTime(),
      ),
    ).toBe(true);
    const booked = await request(app.getHttpServer())
      .post('/bookings')
      .set(guest)
      .send({
        contactEmail: 'cfg-e2e@same.test',
        contactName: 'João Silva',
        contactPhone: '+5531999999999',
        scheduledAt,
        serviceIds: [serviceId],
      })
      .expect(201);

    const rows = (await ds.query(
      `SELECT a.resource_id, a.requirement_id
         FROM booking.booking_line_resource_assignments a
         JOIN booking.booking_lines l ON l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id
        WHERE a.tenant_id = $1 AND l.booking_id = $2`,
      [tenantAId, booked.body.bookingId],
    )) as { resource_id: string; requirement_id: string }[];
    expect(rows.map((row) => row.requirement_id).sort()).toEqual([...requirementIds].sort());
    expect(new Set(rows.map((row) => row.resource_id)).size).toBe(2);

    const detail = await request(app.getHttpServer())
      .get(`/bookings/${booked.body.bookingId}`)
      .set(actorHeaders(tenantAId, ACTOR_ID))
      .expect(200);
    expect(
      (detail.body.resources as { requirementId: string; requirementLabel: string }[]).map((r) => [
        r.requirementId,
        r.requirementLabel,
      ]),
    ).toEqual([
      [requirementIds[0], 'Kit'],
      [requirementIds[1], 'Camera'],
    ]);
  });
});
