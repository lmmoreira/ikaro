import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { nextWeekday } from '../../../../test/utils/date-helpers';
import { seedOccupiedBlockWithSpec } from '../../../../test/utils/seed-resource-occupancy';
import { ResourceType } from '../../domain/resource.types';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { CustomerEntityBuilder } from '../../../../test/builders/customer/index';
import { CustomerEntity } from '../../../customer/infrastructure/entities/customer.entity';
import { PlatformModule } from '../../../platform/platform.module';
import { ResourceOccupancyEntity } from '../entities/resource-occupancy.entity';
import {
  createSameTypeService as createSameTypeServiceFixture,
  SameTypeService,
} from '../../../../test/utils/same-type-requirements-fixture';

const TEST_KEY = 'booking-integ-test-key-same-type-xxxx'; // 36+ chars
const ACTOR_ID = '20000000-0000-4000-8000-000000000a72';

function guestHeaders(tenantId: string) {
  return { 'x-tenant-id': tenantId, 'x-correlation-id': '01980000-0000-7000-8000-0000000000e1' };
}

// TD72 Story 1: a service holding two requirements of one resource type (a lighting kit and a
// camera, both EQUIPMENT). The editor cannot configure that yet, so the second requirement row is
// inserted straight into the table, which no longer carries a unique-by-type constraint.
describe('Same-type requirements — booking and availability (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  let tenantAId: string;
  let tenantBId: string;
  let customerId: string;
  let slotCounter = 0;

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = TEST_KEY;
    ({ app, ds, eventBus } = await createBookingIntegrationApp({ extraModules: [PlatformModule] }));
    const run = Date.now().toString(36);
    tenantAId = await createTenant('Same Type A', `same-type-a-${run}`, `a-${run}@same.test`);
    tenantBId = await createTenant('Same Type B', `same-type-b-${run}`, `b-${run}@same.test`);
    const customer = new CustomerEntityBuilder()
      .withTenantId(tenantAId)
      .withGoogleOAuthId(`sub-same-type-${run}`)
      .withEmail(`cliente-${run}@same.test`)
      .withName('Cliente Mesmo Tipo')
      .withPhone('+5531988888888')
      .build();
    await ds.getRepository(CustomerEntity).save(customer);
    customerId = customer.id;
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

  const createSameTypeService = (
    tenantId: string,
    resourceCount: number,
    mode: 'AUTO_ANY' | 'CUSTOMER_CHOICE' = 'AUTO_ANY',
  ) =>
    createSameTypeServiceFixture(app, ds, {
      tenantId,
      actorId: ACTOR_ID,
      resourceCount,
      mode,
      resourceNamePrefix: `Equipment ${slotCounter}`,
    });

  // Every test creates its own resources, so cycling the day offset never makes two tests contend,
  // and it keeps the slot inside the booking window however many a test asks for.
  const nextSlot = (): string => `${nextWeekday(3, 3 + (slotCounter++ % 8))}T13:00:00.000Z`;

  const book = (
    tenantId: string,
    serviceId: string,
    scheduledAt: string,
    email: string,
    resourceSelections?: unknown[],
  ) =>
    request(app.getHttpServer())
      .post('/bookings')
      .set(guestHeaders(tenantId))
      .send({
        contactEmail: email,
        contactName: 'João Silva',
        contactPhone: '+5531999999999',
        scheduledAt,
        serviceIds: [serviceId],
        ...(resourceSelections ? { resourceSelections } : {}),
      });

  const availability = async (
    tenantId: string,
    serviceId: string,
    scheduledAt: string,
    resourceSelections?: string,
  ) => {
    const query = resourceSelections ? `&resourceSelections=${resourceSelections}` : '';
    return request(app.getHttpServer())
      .get(
        `/schedule/availability?date=${scheduledAt.slice(0, 10)}&serviceIds=${serviceId}${query}`,
      )
      .set(guestHeaders(tenantId));
  };

  const offersSlot = async (
    tenantId: string,
    serviceId: string,
    scheduledAt: string,
  ): Promise<boolean> => {
    const { body } = await availability(tenantId, serviceId, scheduledAt).then((res) => {
      expect(res.status).toBe(200);
      return res;
    });
    return (body.slots as { startsAt: string }[]).some(
      (slot) => new Date(slot.startsAt).getTime() === new Date(scheduledAt).getTime(),
    );
  };

  const occupancy = (tenantId: string, resourceIds: string[], scheduledAt: string) =>
    ds.getRepository(ResourceOccupancyEntity).find({
      where: { tenantId, resourceId: In(resourceIds), startsAt: new Date(scheduledAt) },
    });

  const assignments = (tenantId: string, bookingId: string) =>
    ds.query(
      `SELECT a.resource_id, a.requirement_id, a.assigned_at
         FROM booking.booking_line_resource_assignments a
         JOIN booking.booking_lines l ON l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id
        WHERE a.tenant_id = $1 AND l.booking_id = $2
        ORDER BY a.requirement_id, a.assigned_at DESC`,
      [tenantId, bookingId],
    ) as Promise<{ resource_id: string; requirement_id: string; assigned_at: Date }[]>;

  it('offers the slot only while both requirements have their own free resource, and a booking fills one resource per requirement', async () => {
    const { serviceId, requirementIds, resourceIds } = await createSameTypeService(tenantAId, 2);
    const scheduledAt = nextSlot();
    expect(await offersSlot(tenantAId, serviceId, scheduledAt)).toBe(true);

    const booked = await book(tenantAId, serviceId, scheduledAt, 'um@same.test').expect(201);

    const rows = await assignments(tenantAId, booked.body.bookingId as string);
    expect(rows.map((row) => row.requirement_id).sort()).toEqual([...requirementIds].sort());
    expect(new Set(rows.map((row) => row.resource_id)).size).toBe(2);
    expect(await occupancy(tenantAId, resourceIds, scheduledAt)).toHaveLength(2);
    expect(await offersSlot(tenantAId, serviceId, scheduledAt)).toBe(false);
  });

  it('never offers or books a slot when only one resource could serve the two requirements', async () => {
    const { serviceId, resourceIds } = await createSameTypeService(tenantAId, 1);
    const scheduledAt = nextSlot();

    expect(await offersSlot(tenantAId, serviceId, scheduledAt)).toBe(false);
    const refused = await book(tenantAId, serviceId, scheduledAt, 'so-um@same.test');

    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE');
    expect(await occupancy(tenantAId, resourceIds, scheduledAt)).toHaveLength(0);
  });

  it('two concurrent requests for the last pair: exactly one wins, the other gets 409, never a constraint error', async () => {
    const { serviceId, resourceIds } = await createSameTypeService(tenantAId, 2);
    const scheduledAt = nextSlot();

    const results = await Promise.all([
      book(tenantAId, serviceId, scheduledAt, 'corrida-1@same.test'),
      book(tenantAId, serviceId, scheduledAt, 'corrida-2@same.test'),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await occupancy(tenantAId, resourceIds, scheduledAt)).toHaveLength(2);
  });

  it('a pick by requirement id binds that requirement, and the other one takes the remaining resource', async () => {
    const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
      tenantAId,
      2,
      'CUSTOMER_CHOICE',
    );
    const scheduledAt = nextSlot();
    const [first, second] = resourceIds;

    const booked = await book(tenantAId, serviceId, scheduledAt, 'escolha@same.test', [
      { requirementId: requirementIds[0], resourceId: second },
      { requirementId: requirementIds[1], resourceId: first },
    ]).expect(201);

    const rows = await assignments(tenantAId, booked.body.bookingId as string);
    expect(rows.find((row) => row.requirement_id === requirementIds[0])?.resource_id).toBe(second);
    expect(rows.find((row) => row.requirement_id === requirementIds[1])?.resource_id).toBe(first);
  });

  it('refuses the whole booking, holding neither resource, when the second equipment the customer picked is busy', async () => {
    const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
      tenantAId,
      2,
      'CUSTOMER_CHOICE',
    );
    const scheduledAt = nextSlot();
    const startsAt = new Date(scheduledAt);
    await seedOccupiedBlockWithSpec(ds, tenantAId, resourceIds[1], {
      resourceType: ResourceType.EQUIPMENT,
      lockState: 'COMMITTED',
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
    });

    const refused = await book(tenantAId, serviceId, scheduledAt, 'segundo-ocupado@same.test', [
      { requirementId: requirementIds[0], resourceId: resourceIds[0] },
      { requirementId: requirementIds[1], resourceId: resourceIds[1] },
    ]);

    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('BOOKING_BUNDLE_PARTIALLY_UNAVAILABLE');
    // Only the other booking's own row exists: the free first equipment was not taken.
    expect(await occupancy(tenantAId, [resourceIds[0]], scheduledAt)).toHaveLength(0);
    expect(await occupancy(tenantAId, [resourceIds[1]], scheduledAt)).toHaveLength(1);
  });

  it('refuses the whole booking when the first equipment the customer picked is busy, and a swapped pick does not get around it', async () => {
    const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
      tenantAId,
      2,
      'CUSTOMER_CHOICE',
    );
    const scheduledAt = nextSlot();
    const startsAt = new Date(scheduledAt);
    await seedOccupiedBlockWithSpec(ds, tenantAId, resourceIds[0], {
      resourceType: ResourceType.EQUIPMENT,
      lockState: 'COMMITTED',
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
    });

    const picks = (first: string, second: string) => [
      { requirementId: requirementIds[0], resourceId: first },
      { requirementId: requirementIds[1], resourceId: second },
    ];
    const asPicked = await book(
      tenantAId,
      serviceId,
      scheduledAt,
      'primeiro-ocupado@same.test',
      picks(resourceIds[0], resourceIds[1]),
    );
    const swapped = await book(
      tenantAId,
      serviceId,
      scheduledAt,
      'trocado@same.test',
      picks(resourceIds[1], resourceIds[0]),
    );

    expect(asPicked.status).toBe(409);
    expect(swapped.status).toBe(409);
    expect(await occupancy(tenantAId, [resourceIds[1]], scheduledAt)).toHaveLength(0);
  });

  it('refuses a legacy pick by type, a 422, when the service holds two choices of that type', async () => {
    const { serviceId, resourceIds } = await createSameTypeService(tenantAId, 2, 'CUSTOMER_CHOICE');
    const scheduledAt = nextSlot();

    const refused = await book(tenantAId, serviceId, scheduledAt, 'legado@same.test', [
      { serviceId, legIndex: null, resourceType: 'EQUIPMENT', resourceId: resourceIds[0] },
    ]);

    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
    expect(await occupancy(tenantAId, resourceIds, scheduledAt)).toHaveLength(0);
  });

  it("rejects a requirement id that no requested service holds, including another tenant's, and writes nothing", async () => {
    const own = await createSameTypeService(tenantAId, 2, 'CUSTOMER_CHOICE');
    const foreign = await createSameTypeService(tenantBId, 2, 'CUSTOMER_CHOICE');
    const scheduledAt = nextSlot();

    const refused = await book(tenantAId, own.serviceId, scheduledAt, 'alheio@same.test', [
      { requirementId: foreign.requirementIds[0], resourceId: own.resourceIds[0] },
    ]);

    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
    expect(await occupancy(tenantAId, own.resourceIds, scheduledAt)).toHaveLength(0);
    const read = await availability(
      tenantAId,
      own.serviceId,
      scheduledAt,
      `${own.serviceId}:${foreign.requirementIds[0]}:${own.resourceIds[0]}`,
    );
    expect(read.status).toBe(422);
    expect(read.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
  });

  it('narrows availability by a requirement-id pin: a busy pin removes the slot, a free pin keeps it', async () => {
    const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
      tenantAId,
      4,
      'CUSTOMER_CHOICE',
    );
    const scheduledAt = nextSlot();
    await book(tenantAId, serviceId, scheduledAt, 'ocupa@same.test', [
      { requirementId: requirementIds[0], resourceId: resourceIds[0] },
      { requirementId: requirementIds[1], resourceId: resourceIds[1] },
    ]).expect(201);

    const pinnedBusy = await availability(
      tenantAId,
      serviceId,
      scheduledAt,
      `${serviceId}:${requirementIds[0]}:${resourceIds[0]}`,
    );
    const pinnedFree = await availability(
      tenantAId,
      serviceId,
      scheduledAt,
      `${serviceId}:${requirementIds[0]}:${resourceIds[2]}`,
    );

    const offers = (res: request.Response) =>
      (res.body.slots as { startsAt: string }[]).some(
        (slot) => new Date(slot.startsAt).getTime() === new Date(scheduledAt).getTime(),
      );
    expect(pinnedBusy.status).toBe(200);
    expect(offers(pinnedBusy)).toBe(false);
    expect(offers(pinnedFree)).toBe(true);
  });

  it('GET /public/services/:id/resource-options returns the id and label of each requirement', async () => {
    const { serviceId, requirementIds } = await createSameTypeService(
      tenantAId,
      2,
      'CUSTOMER_CHOICE',
    );

    const { body } = await request(app.getHttpServer())
      .get(`/services/${serviceId}/resource-options`)
      .set(guestHeaders(tenantAId))
      .expect(200);

    expect(
      (body.requirements as { requirementId: string; label: string }[]).map((r) => [
        r.requirementId,
        r.label,
      ]),
    ).toEqual([
      [requirementIds[0], 'Lighting kit'],
      [requirementIds[1], 'Camera'],
    ]);
  });
  describe('approval and reschedule replay, per requirement', () => {
    const pickBody = (ids: string[], requirementIds: string[]) =>
      requirementIds.map((requirementId, index) => ({ requirementId, resourceId: ids[index] }));

    const resourceOf = async (bookingId: string, requirementId: string) =>
      (await assignments(tenantAId, bookingId)).find((row) => row.requirement_id === requirementId)
        ?.resource_id;

    it('approval keeps each requirement on the resource the customer picked', async () => {
      const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
        tenantAId,
        2,
        'CUSTOMER_CHOICE',
      );
      const scheduledAt = nextSlot();
      const booked = await book(
        tenantAId,
        serviceId,
        scheduledAt,
        'aprova@same.test',
        pickBody([resourceIds[1], resourceIds[0]], requirementIds),
      ).expect(201);
      const bookingId = booked.body.bookingId as string;

      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/approve`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .expect(200);

      expect(await resourceOf(bookingId, requirementIds[0])).toBe(resourceIds[1]);
      expect(await resourceOf(bookingId, requirementIds[1])).toBe(resourceIds[0]);
      expect(await assignments(tenantAId, bookingId)).toHaveLength(2);
    });

    it('a reschedule replays the picks, a swap moves each requirement, and swapping back reads the original', async () => {
      const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
        tenantAId,
        2,
        'CUSTOMER_CHOICE',
      );
      const [first, second] = resourceIds;
      const booked = await book(
        tenantAId,
        serviceId,
        nextSlot(),
        'troca@same.test',
        pickBody([first, second], requirementIds),
      ).expect(201);
      const bookingId = booked.body.bookingId as string;
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/approve`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .expect(200);
      const reschedule = (body: Record<string, unknown>) =>
        request(app.getHttpServer())
          .patch(`/bookings/${bookingId}/reschedule-admin`)
          .set(actorHeaders(tenantAId, ACTOR_ID))
          .send(body);

      await reschedule({ scheduledAt: nextSlot() }).expect(200);
      expect(await resourceOf(bookingId, requirementIds[0])).toBe(first);
      expect(await resourceOf(bookingId, requirementIds[1])).toBe(second);

      await reschedule({
        scheduledAt: nextSlot(),
        resourceSelections: pickBody([second, first], requirementIds),
      }).expect(200);
      expect(await resourceOf(bookingId, requirementIds[0])).toBe(second);
      expect(await resourceOf(bookingId, requirementIds[1])).toBe(first);

      await reschedule({
        scheduledAt: nextSlot(),
        resourceSelections: pickBody([first, second], requirementIds),
      }).expect(200);
      const detail = await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .expect(200);
      expect(detail.body.resources).toHaveLength(2);
      expect(await resourceOf(bookingId, requirementIds[0])).toBe(first);
      expect(await resourceOf(bookingId, requirementIds[1])).toBe(second);

      // Once the booking is cancelled its occupancy rows are gone; the read falls back to the latest
      // assignment of each requirement, which is the original pick again, not the swapped one.
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/cancel-admin`)
        .set(actorHeaders(tenantAId, ACTOR_ID, 'MANAGER'))
        .send({ reason: 'Troca de equipamento' })
        .expect(200);
      const cancelled = await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .expect(200);
      expect(cancelled.body.resources).toHaveLength(2);
      expect(await resourceOf(bookingId, requirementIds[0])).toBe(first);
      expect(await resourceOf(bookingId, requirementIds[1])).toBe(second);
    });

    it('rejects an unknown requirement id on a reschedule body and leaves the booking where it was', async () => {
      const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
        tenantAId,
        2,
        'CUSTOMER_CHOICE',
      );
      const at = nextSlot();
      const booked = await book(
        tenantAId,
        serviceId,
        at,
        'desconhecido@same.test',
        pickBody(resourceIds, requirementIds),
      ).expect(201);
      const bookingId = booked.body.bookingId as string;
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/approve`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .expect(200);

      const refused = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          scheduledAt: nextSlot(),
          resourceSelections: [{ requirementId: uuidv7(), resourceId: resourceIds[0] }],
        });

      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
      expect(await occupancy(tenantAId, resourceIds, at)).toHaveLength(2);
    });
  });
  it('availability and booking agree at every fill level of a pool of three: offered exactly while two resources are free', async () => {
    const { serviceId, resourceIds } = await createSameTypeService(tenantAId, 3);
    const scheduledAt = nextSlot();

    const offeredBefore = await offersSlot(tenantAId, serviceId, scheduledAt);
    const first = await book(tenantAId, serviceId, scheduledAt, 'nivel-1@same.test');
    const offeredAfterFirst = await offersSlot(tenantAId, serviceId, scheduledAt);
    const second = await book(tenantAId, serviceId, scheduledAt, 'nivel-2@same.test');

    expect([offeredBefore, first.status]).toEqual([true, 201]);
    // Two of the three are taken, so one is left for two requirements: neither side may say yes.
    expect([offeredAfterFirst, second.status]).toEqual([false, 409]);
    expect(await occupancy(tenantAId, resourceIds, scheduledAt)).toHaveLength(2);
  });

  it('a booking written before TD72 (no requirement id on its rows) still replays on approval and reschedule', async () => {
    const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
      tenantAId,
      2,
      'CUSTOMER_CHOICE',
    );
    // The legacy mapping by service, leg and type needs exactly one requirement of that type.
    await ds.query(
      `DELETE FROM booking.service_resource_requirements WHERE tenant_id = $1 AND id = $2`,
      [tenantAId, requirementIds[1]],
    );
    const booked = await book(tenantAId, serviceId, nextSlot(), 'legado-nulo@same.test', [
      { requirementId: requirementIds[0], resourceId: resourceIds[1] },
    ]).expect(201);
    const bookingId = booked.body.bookingId as string;
    await ds.query(
      `UPDATE booking.booking_line_resource_assignments a SET requirement_id = NULL
         FROM booking.booking_lines l
        WHERE l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id AND l.booking_id = $1`,
      [bookingId],
    );

    await request(app.getHttpServer())
      .patch(`/bookings/${bookingId}/approve`)
      .set(actorHeaders(tenantAId, ACTOR_ID))
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/bookings/${bookingId}/reschedule-admin`)
      .set(actorHeaders(tenantAId, ACTOR_ID))
      .send({ scheduledAt: nextSlot() })
      .expect(200);

    const rows = await assignments(tenantAId, bookingId);
    // The replayed pick is the one the booking held, adopted by its requirement, in one row.
    expect(rows).toHaveLength(1);
    expect(rows[0].resource_id).toBe(resourceIds[1]);
    expect(rows[0].requirement_id).toBe(requirementIds[0]);
  });
  describe('tenant isolation and role matrix for a requirement-id pick', () => {
    const asCustomer = () => actorHeaders(tenantAId, customerId, 'CUSTOMER');
    const asStaff = () => actorHeaders(tenantAId, ACTOR_ID, 'STAFF');
    const asManager = () => actorHeaders(tenantAId, ACTOR_ID, 'MANAGER');

    const post = (path: string, headers: Record<string, string>, body: Record<string, unknown>) =>
      request(app.getHttpServer()).post(path).set(headers).send(body);

    it("rejects another tenant's requirement id on the authenticated booking, writes nothing", async () => {
      const own = await createSameTypeService(tenantAId, 2, 'CUSTOMER_CHOICE');
      const foreign = await createSameTypeService(tenantBId, 2, 'CUSTOMER_CHOICE');
      const scheduledAt = nextSlot();

      const refused = await post('/bookings/authenticated', asCustomer(), {
        scheduledAt,
        serviceIds: [own.serviceId],
        resourceSelections: [
          { requirementId: foreign.requirementIds[0], resourceId: own.resourceIds[0] },
        ],
      });

      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
      expect(await occupancy(tenantAId, own.resourceIds, scheduledAt)).toHaveLength(0);
    });

    it("rejects another tenant's requirement id on a reschedule body, keeps the booking where it was", async () => {
      const own = await createSameTypeService(tenantAId, 2, 'CUSTOMER_CHOICE');
      const foreign = await createSameTypeService(tenantBId, 2, 'CUSTOMER_CHOICE');
      const at = nextSlot();
      const booked = await book(
        tenantAId,
        own.serviceId,
        at,
        'reagenda-alheio@same.test',
        own.requirementIds.map((requirementId, index) => ({
          requirementId,
          resourceId: own.resourceIds[index],
        })),
      ).expect(201);
      const bookingId = booked.body.bookingId as string;
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/approve`)
        .set(asManager())
        .expect(200);

      const refused = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(asManager())
        .send({
          scheduledAt: nextSlot(),
          resourceSelections: [
            { requirementId: foreign.requirementIds[0], resourceId: own.resourceIds[0] },
          ],
        });

      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
      expect(await occupancy(tenantAId, own.resourceIds, at)).toHaveLength(2);
    });

    it("keeps today's access: guest, customer, staff and manager each book with a requirement-id pick", async () => {
      const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
        tenantAId,
        8,
        'CUSTOMER_CHOICE',
      );
      const pick = (index: number) => [
        { requirementId: requirementIds[0], resourceId: resourceIds[index * 2] },
        { requirementId: requirementIds[1], resourceId: resourceIds[index * 2 + 1] },
      ];
      const scheduledAt = nextSlot();

      const guest = await book(tenantAId, serviceId, scheduledAt, 'g@same.test', pick(0));
      const customer = await post('/bookings/authenticated', asCustomer(), {
        scheduledAt,
        serviceIds: [serviceId],
        resourceSelections: pick(1),
      });
      const staff = await post('/bookings/staff', asStaff(), {
        scheduledAt,
        serviceIds: [serviceId],
        customerId,
        resourceSelections: pick(2),
      });
      const manager = await post('/bookings/staff', asManager(), {
        scheduledAt,
        serviceIds: [serviceId],
        customerId,
        resourceSelections: pick(3),
      });

      expect([guest.status, customer.status, staff.status, manager.status]).toEqual([
        201, 201, 201, 201,
      ]);
      expect(await occupancy(tenantAId, resourceIds, scheduledAt)).toHaveLength(8);
    });

    it("keeps today's access on the availability reads: every role gets the same answer for a requirement-id pin", async () => {
      const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
        tenantAId,
        3,
        'CUSTOMER_CHOICE',
      );
      const scheduledAt = nextSlot();
      const pin = `${serviceId}:${requirementIds[0]}:${resourceIds[0]}`;
      const read = (headers: Record<string, string>) =>
        request(app.getHttpServer())
          .get(
            `/schedule/availability?date=${scheduledAt.slice(0, 10)}&serviceIds=${serviceId}&resourceSelections=${pin}`,
          )
          .set(headers);

      const answers = await Promise.all(
        [guestHeaders(tenantAId), asCustomer(), asStaff(), asManager()].map(read),
      );

      expect(answers.map((res) => res.status)).toEqual([200, 200, 200, 200]);
      const starts = answers.map((res) =>
        (res.body.slots as { startsAt: string }[]).map((slot) => slot.startsAt),
      );
      expect(starts.every((list) => list.length > 0)).toBe(true);
      expect(new Set(starts.map((list) => JSON.stringify(list))).size).toBe(1);
    });

    it('a customer cannot reach the staff create route with a requirement-id pick', async () => {
      const { serviceId, requirementIds, resourceIds } = await createSameTypeService(
        tenantAId,
        2,
        'CUSTOMER_CHOICE',
      );

      const refused = await post('/bookings/staff', asCustomer(), {
        scheduledAt: nextSlot(),
        serviceIds: [serviceId],
        customerId,
        resourceSelections: requirementIds.map((requirementId, index) => ({
          requirementId,
          resourceId: resourceIds[index],
        })),
      });

      expect(refused.status).toBe(403);
    });
  });

  // TD72 Story 2: the read side and the operations stop reading the resource type as the identity of
  // a pick. A booking holding a lighting kit and a camera (both EQUIPMENT) shows, reschedules and
  // reassigns each one on its own requirement.
  describe('read side and operations keyed by requirement (TD72 Story 2)', () => {
    const asManager = () => actorHeaders(tenantAId, ACTOR_ID, 'MANAGER');
    const asCustomer = () => actorHeaders(tenantAId, customerId, 'CUSTOMER');
    const pickBody = (ids: string[], requirementIds: string[]) =>
      requirementIds.map((requirementId, index) => ({ requirementId, resourceId: ids[index] }));
    const labelOf = (requirementIds: string[], requirementId: string) =>
      ['Lighting kit', 'Camera'][requirementIds.indexOf(requirementId)];

    async function approvedGuestBooking(
      service: SameTypeService,
      mode: 'pick' | 'auto',
      email: string,
    ): Promise<string> {
      const booked = await book(
        tenantAId,
        service.serviceId,
        nextSlot(),
        email,
        mode === 'pick' ? pickBody(service.resourceIds, service.requirementIds) : undefined,
      ).expect(201);
      const bookingId = booked.body.bookingId as string;
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/approve`)
        .set(asManager())
        .expect(200);
      return bookingId;
    }

    it('the booking detail shows two separate rows, one per requirement, each with its label, in requirement order', async () => {
      const service = await createSameTypeService(tenantAId, 2, 'CUSTOMER_CHOICE');
      // The second requirement is picked first on purpose: the order comes from the requirement.
      const bookingId = await approvedGuestBooking(service, 'pick', 'detalhe@same.test');

      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(asManager())
        .expect(200);

      expect(
        body.resources.map((r: { requirementId: string; requirementLabel: string }) => [
          r.requirementId,
          r.requirementLabel,
        ]),
      ).toEqual([
        [service.requirementIds[0], 'Lighting kit'],
        [service.requirementIds[1], 'Camera'],
      ]);
    });

    it('a booking written before TD72 still reads: the NULL requirement id is attributed through its unambiguous type', async () => {
      const service = await createSameTypeService(tenantAId, 2, 'CUSTOMER_CHOICE');
      await ds.query(
        `DELETE FROM booking.service_resource_requirements WHERE tenant_id = $1 AND id = $2`,
        [tenantAId, service.requirementIds[1]],
      );
      const booked = await book(
        tenantAId,
        service.serviceId,
        nextSlot(),
        'legado-leitura@same.test',
        [{ requirementId: service.requirementIds[0], resourceId: service.resourceIds[0] }],
      ).expect(201);
      const bookingId = booked.body.bookingId as string;
      await ds.query(
        `UPDATE booking.booking_line_resource_assignments a SET requirement_id = NULL
           FROM booking.booking_lines l
          WHERE l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id AND l.booking_id = $1`,
        [bookingId],
      );

      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(asManager())
        .expect(200);

      expect(body.resources).toEqual([
        expect.objectContaining({
          requirementId: service.requirementIds[0],
          requirementLabel: 'Lighting kit',
          origin: 'CUSTOMER_CHOICE',
        }),
      ]);
    });

    it("the customer's reschedule options keep both picks apart, and a reschedule with them replays both", async () => {
      const service = await createSameTypeService(tenantAId, 2, 'CUSTOMER_CHOICE');
      const booked = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(asCustomer())
        .send({
          scheduledAt: nextSlot(),
          serviceIds: [service.serviceId],
          resourceSelections: pickBody(service.resourceIds, service.requirementIds),
        })
        .expect(201);
      const bookingId = booked.body.bookingId as string;
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/approve`)
        .set(asManager())
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(asCustomer())
        .expect(200);

      expect(
        body.reschedule.resourceSelections.map((s: Record<string, unknown>) => [
          s['requirementId'],
          s['requirementLabel'],
          s['resourceId'],
          s['resourceType'],
        ]),
      ).toEqual([
        [service.requirementIds[0], 'Lighting kit', service.resourceIds[0], 'EQUIPMENT'],
        [service.requirementIds[1], 'Camera', service.resourceIds[1], 'EQUIPMENT'],
      ]);
      expect(
        body.reschedule.keptPicks.map((p: { requirementLabel: string }) => p.requirementLabel),
      ).toEqual(['Lighting kit', 'Camera']);

      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(asManager())
        .send({
          scheduledAt: nextSlot(),
          resourceSelections: body.reschedule.resourceSelections.map(
            (s: { requirementId: string; resourceId: string }) => ({
              requirementId: s.requirementId,
              resourceId: s.resourceId,
            }),
          ),
        })
        .expect(200);
      const rows = await assignments(tenantAId, bookingId);
      expect(rows.map((r) => [r.requirement_id, r.resource_id]).sort()).toEqual(
        service.requirementIds.map((id, i) => [id, service.resourceIds[i]]).sort(),
      );
    });

    it('a REASSIGN moves only the requirement the deactivated resource filled, tells the manager which one, and the email event carries its label', async () => {
      const service = await createSameTypeService(tenantAId, 3, 'AUTO_ANY');
      const bookingId = await approvedGuestBooking(service, 'auto', 'reatribui@same.test');
      const before = await assignments(tenantAId, bookingId);
      expect(before).toHaveLength(2);
      const source = before[0];
      const kept = before[1];
      await request(app.getHttpServer())
        .delete(`/resources/${source.resource_id}`)
        .set(asManager())
        .expect(204);

      const open = await request(app.getHttpServer())
        .get('/scheduling-exceptions?status=OPEN')
        .set(asManager())
        .expect(200);
      const entry = (
        open.body.items as {
          id: string;
          affectedId: string;
          booking: { requirementLabel: string | null };
        }[]
      ).find((item) => item.affectedId === bookingId)!;
      const movedLabel = labelOf(service.requirementIds, source.requirement_id);
      expect(entry.booking.requirementLabel).toBe(movedLabel);

      eventBus.published.length = 0;
      await request(app.getHttpServer())
        .post('/scheduling-exceptions/resolve')
        .set(asManager())
        .send({ exceptionIds: [entry.id], resolutionType: 'REASSIGN', target: { mode: 'AUTO' } })
        .expect(200);

      const rows = await ds.query(
        `SELECT ro.resource_id, a.requirement_id
           FROM booking.resource_occupancy ro
           JOIN booking.booking_line_resource_assignments a
             ON a.tenant_id = ro.tenant_id AND a.id = ro.booking_line_resource_assignment_id
           JOIN booking.booking_lines l ON l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id
          WHERE ro.tenant_id = $1 AND l.booking_id = $2`,
        [tenantAId, bookingId],
      );
      const byRequirement = new Map(
        (rows as { resource_id: string; requirement_id: string }[]).map((r) => [
          r.requirement_id,
          r.resource_id,
        ]),
      );
      expect(byRequirement.get(kept.requirement_id)).toBe(kept.resource_id);
      expect(byRequirement.get(source.requirement_id)).not.toBe(source.resource_id);
      expect(byRequirement.get(source.requirement_id)).not.toBe(kept.resource_id);

      const reassigned = eventBus.published.filter(
        (e) => e.eventName === 'BookingResourceReassigned',
      );
      expect(reassigned).toHaveLength(1);
      expect(reassigned[0].data['requirementLabel']).toBe(movedLabel);
      expect(reassigned[0].data['newResourceName']).toEqual(expect.any(String));
    });

    const resolveReassign = (exceptionId: string, target: Record<string, unknown>) =>
      request(app.getHttpServer())
        .post('/scheduling-exceptions/resolve')
        .set(asManager())
        .send({ exceptionIds: [exceptionId], resolutionType: 'REASSIGN', target });

    const openEntryOf = async (bookingId: string) => {
      const open = await request(app.getHttpServer())
        .get('/scheduling-exceptions?status=OPEN')
        .set(asManager())
        .expect(200);
      return (open.body.items as { id: string; affectedId: string }[]).find(
        (item) => item.affectedId === bookingId,
      )!;
    };

    it('a REASSIGN of a booking written before TD72 (NULL requirement id) still moves it, through the unambiguous type', async () => {
      const service = await createSameTypeService(tenantAId, 3, 'AUTO_ANY');
      await ds.query(
        `DELETE FROM booking.service_resource_requirements WHERE tenant_id = $1 AND id = $2`,
        [tenantAId, service.requirementIds[1]],
      );
      const booked = await book(
        tenantAId,
        service.serviceId,
        nextSlot(),
        'legado-reatribui@same.test',
      ).expect(201);
      const bookingId = booked.body.bookingId as string;
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/approve`)
        .set(asManager())
        .expect(200);
      await ds.query(
        `UPDATE booking.booking_line_resource_assignments a SET requirement_id = NULL
           FROM booking.booking_lines l
          WHERE l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id AND l.booking_id = $1`,
        [bookingId],
      );
      const [source] = await assignments(tenantAId, bookingId);
      await request(app.getHttpServer())
        .delete(`/resources/${source.resource_id}`)
        .set(asManager())
        .expect(204);
      const entry = await openEntryOf(bookingId);

      const { body } = await resolveReassign(entry.id, { mode: 'AUTO' }).expect(200);

      expect(body.results[0].outcome).toBe('RESOLVED');
      const live = await ds.query(
        `SELECT ro.resource_id
           FROM booking.resource_occupancy ro
           JOIN booking.booking_line_resource_assignments a
             ON a.tenant_id = ro.tenant_id AND a.id = ro.booking_line_resource_assignment_id
           JOIN booking.booking_lines l ON l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id
          WHERE ro.tenant_id = $1 AND l.booking_id = $2`,
        [tenantAId, bookingId],
      );
      expect(live).toHaveLength(1);
      expect(service.resourceIds).toContain(live[0].resource_id);
      expect(live[0].resource_id).not.toBe(source.resource_id);
    });

    it("refuses another tenant's resource as an explicit REASSIGN target and leaves the booking's occupancy intact", async () => {
      const own = await createSameTypeService(tenantAId, 3, 'AUTO_ANY');
      const foreign = await createSameTypeService(tenantBId, 3, 'AUTO_ANY');
      const bookingId = await approvedGuestBooking(own, 'auto', 'alvo-externo@same.test');
      const [source] = await assignments(tenantAId, bookingId);
      await request(app.getHttpServer())
        .delete(`/resources/${source.resource_id}`)
        .set(asManager())
        .expect(204);
      const entry = await openEntryOf(bookingId);
      const occupiedBefore = await ds.query(
        `SELECT ro.resource_id FROM booking.resource_occupancy ro
           JOIN booking.booking_line_resource_assignments a
             ON a.tenant_id = ro.tenant_id AND a.id = ro.booking_line_resource_assignment_id
           JOIN booking.booking_lines l ON l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id
          WHERE ro.tenant_id = $1 AND l.booking_id = $2 ORDER BY ro.resource_id`,
        [tenantAId, bookingId],
      );

      const { body } = await resolveReassign(entry.id, {
        resourceId: foreign.resourceIds[0],
      }).expect(200);

      expect(body.results[0]).toMatchObject({
        outcome: 'STILL_OPEN',
        errorCode: 'BOOKING_EXCEPTION_REASSIGN_TARGET_INVALID',
      });
      const occupiedAfter = await ds.query(
        `SELECT ro.resource_id FROM booking.resource_occupancy ro
           JOIN booking.booking_line_resource_assignments a
             ON a.tenant_id = ro.tenant_id AND a.id = ro.booking_line_resource_assignment_id
           JOIN booking.booking_lines l ON l.tenant_id = a.tenant_id AND l.line_id = a.booking_line_id
          WHERE ro.tenant_id = $1 AND l.booking_id = $2 ORDER BY ro.resource_id`,
        [tenantAId, bookingId],
      );
      expect(occupiedAfter).toEqual(occupiedBefore);
      expect(
        await ds.query(
          `SELECT 1 FROM booking.resource_occupancy WHERE tenant_id = $1 AND resource_id = $2`,
          [tenantBId, foreign.resourceIds[0]],
        ),
      ).toHaveLength(0);
    });

    it("never shows another tenant's booking detail or worklist entry", async () => {
      const service = await createSameTypeService(tenantAId, 2, 'AUTO_ANY');
      const bookingId = await approvedGuestBooking(service, 'auto', 'isolado@same.test');
      const otherManager = actorHeaders(tenantBId, ACTOR_ID, 'MANAGER');

      await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(otherManager)
        .expect(404);
      const worklist = await request(app.getHttpServer())
        .get('/scheduling-exceptions?status=OPEN')
        .set(otherManager)
        .expect(200);
      expect(
        (worklist.body.items as { affectedId: string }[]).some((i) => i.affectedId === bookingId),
      ).toBe(false);
    });
  });
});
