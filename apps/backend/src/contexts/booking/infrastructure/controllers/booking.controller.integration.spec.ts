// @tier critical

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  ServiceEntityBuilder,
  BookingEntityBuilder,
} from '../../../../test/builders/booking/index';
import { CustomerEntityBuilder } from '../../../../test/builders/customer/index';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { futureDate, nextOpenInstant, openSlotAt } from '../../../../test/utils/date-helpers';
import { STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { PlatformModule } from '../../../platform/platform.module';
import { CustomerEntity } from '../../../customer/infrastructure/entities/customer.entity';
import { ServiceEntity } from '../entities/service.entity';
import { BookingEntity } from '../entities/booking.entity';
import { BookingLineEntity } from '../entities/booking-line.entity';
import { BookingLineResourceAssignmentEntity } from '../entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../entities/resource-occupancy.entity';
import { ServiceResourceRequirementEntity } from '../entities/service-resource-requirement.entity';
import { BookingQuoteRevisionEntity } from '../entities/booking-quote-revision.entity';
import { StaffEntityBuilder } from '../../../../test/builders/staff';
import { StaffEntity } from '../../../staff/infrastructure/entities/staff.entity';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { TENANT_ACCESS_PORT } from '../../../../shared/ports/tenant-access.port';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import {
  addDaysUTC,
  todayInTimezone,
  utcDateToLocalDate,
} from '../../../../shared/utils/calendar-date';

const TEST_KEY = 'booking-integ-test-key-booking-xxxx'; // 36 chars
const ACTOR_ID = '20000000-0000-4000-8000-000000000001';
const STAFF_ID = '20000000-0000-4000-8000-000000000002';

const scheduledAt = openSlotAt(2, 13);

function guestHeaders(tenantId: string) {
  return { 'x-tenant-id': tenantId, 'x-correlation-id': '01980000-0000-7000-8000-0000000000c1' };
}

describe('BookingController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let storageService: InMemoryStorageService;
  let tenantAId: string;
  let tenantBId: string;
  let serviceId: string;
  let servicePickupId: string;

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = TEST_KEY;
    ({ app, ds } = await createBookingIntegrationApp({
      extraModules: [PlatformModule],
    }));
    storageService = app.get(STORAGE_SERVICE);

    // Seed tenants via the canonical API — no direct DB access to the platform context.
    const { body: a } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({
        name: 'Booking Tenant A',
        slug: 'booking-tenant-a',
        adminEmail: 'a@booking.test',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
      })
      .expect(201);
    tenantAId = a.tenantId as string;

    const { body: b } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({
        name: 'Booking Tenant B',
        slug: 'booking-tenant-b',
        adminEmail: 'b@booking.test',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
      })
      .expect(201);
    tenantBId = b.tenantId as string;

    // Seed services with dynamic tenantId
    const svc = new ServiceEntityBuilder()
      .withTenantId(tenantAId)
      .withName('Lavagem Completa')
      .withPriceAmount('100.00')
      .withDurationMinutes(30)
      .withIsActive(true)
      .build();
    await ds.getRepository(ServiceEntity).save(svc);
    serviceId = svc.id;

    const svcPickup = new ServiceEntityBuilder()
      .withTenantId(tenantAId)
      .withName('Coleta em Domicílio')
      .withPriceAmount('50.00')
      .withDurationMinutes(20)
      .withRequiresPickupAddress(true)
      .withIsActive(true)
      .build();
    await ds.getRepository(ServiceEntity).save(svcPickup);
    servicePickupId = svcPickup.id;
  });

  afterAll(async () => {
    delete process.env['PLATFORM_ADMIN_KEY'];
    await app.close();
  });

  const validBody = () => ({
    contactEmail: 'joao@example.com',
    contactName: 'João Silva',
    contactPhone: '+5531999999999',
    scheduledAt,
    serviceIds: [serviceId],
  });

  describe('POST /bookings', () => {
    it('creates a PENDING booking and persists all fields', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send(validBody())
        .expect(201);

      expect(body.bookingId).toBeDefined();
      expect(body.status).toBe('PENDING');
      expect(body.totalDurationMins).toBe(30);
      expect(body.totalPrice.amount).toBe(100);
      expect(body.lines).toHaveLength(1);
      expect(body.lines[0].serviceId).toBe(serviceId);

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: body.bookingId, tenantId: tenantAId } });
      expect(row).not.toBeNull();
      expect(row!.status).toBe('PENDING');
      expect(row!.type).toBe('GUEST');
      expect(row!.contactEmail).toBe('joao@example.com');

      const lines = await ds
        .getRepository(BookingLineEntity)
        .find({ where: { bookingId: body.bookingId } });
      expect(lines).toHaveLength(1);
      expect(lines[0].serviceId).toBe(serviceId);
    });

    it('promotes beforeServicePhotoUrls from tmp/ to the permanent booking path', async () => {
      const tmpPath = `tmp/${tenantAId}/upload-1/car.jpg`;
      storageService.markAsUploaded(tmpPath);

      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), beforeServicePhotoUrls: [tmpPath] })
        .expect(201);

      const row = await ds.getRepository(BookingEntity).findOne({ where: { id: body.bookingId } });
      expect(row!.beforeServicePhotoUrls).toContain(
        `tenants/${tenantAId}/bookings/${body.bookingId}/upload-1/car.jpg`,
      );
    });

    it('stores pickupAddress when a pickup service is selected', async () => {
      const pickup = {
        street: 'Rua das Flores',
        number: '10',
        neighborhood: 'Centro',
        city: 'Belo Horizonte',
        state: 'MG',
        zipCode: '30100000',
      };
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), serviceIds: [servicePickupId], pickupAddress: pickup })
        .expect(201);

      expect(body.pickupAddress).not.toBeNull();
      expect(body.pickupAddress.city).toBe('Belo Horizonte');

      const row = await ds.getRepository(BookingEntity).findOne({ where: { id: body.bookingId } });
      expect(row!.pickupAddress).not.toBeNull();
    });

    it('returns 400 when a pickup service is selected but pickupAddress is absent', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), serviceIds: [servicePickupId] })
        .expect(400);

      expect(body.status).toBe(400);
    });

    it('returns 400 with a coded address error and field when contactAddress has an invalid postal code', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          contactAddress: {
            street: 'Rua das Flores',
            number: '10',
            neighborhood: 'Centro',
            city: 'Belo Horizonte',
            state: 'MG',
            zipCode: '000',
          },
        })
        .expect(400);

      expect(body.code).toBe('ADDRESS_POSTAL_CODE_INVALID');
      expect(body.field).toBe('contactAddress');
    });

    it('returns 400 for an unknown serviceId (not in tenant)', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), serviceIds: ['00000000-0000-4000-8000-000000009999'] })
        .expect(400);

      expect(body.status).toBe(400);
    });

    it('returns 400 when contactPhone is invalid (too short)', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), contactPhone: 'abc' })
        .expect(400);

      expect(body.status).toBe(400);
    });

    it('returns 400 when serviceIds is missing', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          contactEmail: 'x@x.com',
          contactName: 'X',
          contactPhone: '+5531999999999',
          scheduledAt,
        })
        .expect(400);

      expect(body.status).toBe(400);
    });

    it('tenant isolation: booking belongs to correct tenant', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send(validBody())
        .expect(201);

      const wrongTenant = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: body.bookingId, tenantId: tenantBId } });
      expect(wrongTenant).toBeNull();
    });

    it('handles bookings with duplicate serviceIds (two lines)', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({ ...validBody(), serviceIds: [serviceId, serviceId] })
        .expect(201);

      expect(body.lines).toHaveLength(2);
      expect(body.totalDurationMins).toBe(60);
    });
  });

  describe('POST /bookings — resource resolution (M23-S01)', () => {
    // Distinct scheduledAt from the module-level `scheduledAt` above so this block's resource
    // locks never contend with the plain POST /bookings tests' degenerate LOCATION bookings.
    const resolutionScheduledAt = openSlotAt(20, 13);
    let staffResourceId: string;
    let customerChoiceServiceId: string;
    let customerChoiceRequirementId: string;
    let autoAnyServiceId: string;
    let poolServiceId: string;
    let leggedServiceId: string;

    let staffCounter = 0;

    async function createResource(
      type: string,
      name: string,
      tenantId = tenantAId,
    ): Promise<string> {
      let refId: string | undefined;
      if (type === 'STAFF') {
        const staff = new StaffEntityBuilder()
          .withTenantId(tenantId)
          .withEmail(`m23-s01-staff-${staffCounter++}@example.com`)
          .withIsActive(true)
          .build();
        await ds.getRepository(StaffEntity).save(staff);
        refId = staff.id;
      }
      const { body } = await request(app.getHttpServer())
        .post('/resources')
        .set(actorHeaders(tenantId, ACTOR_ID))
        .send({ type, name, ...(refId ? { refId } : {}) })
        .expect(201);
      return body.id as string;
    }

    async function createService(name: string): Promise<string> {
      const { body } = await request(app.getHttpServer())
        .post('/services')
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          name,
          description: 'Descrição',
          priceAmount: 100,
          durationMinutes: 30,
          loyaltyPointsValue: 5,
          requiresPickupAddress: false,
        })
        .expect(201);
      return body.id as string;
    }

    beforeAll(async () => {
      staffResourceId = await createResource('STAFF', 'Ana Souza');
      const staffResourceId2 = await createResource('STAFF', 'Bruno Lima');
      const roomResourceId = await createResource('ROOM', 'Quadra 1');
      const roomResourceId2 = await createResource('ROOM', 'Quadra 2');
      const legRoomResourceId = await createResource('ROOM', 'Sala Spa');
      const legEquipmentResourceId = await createResource('EQUIPMENT', 'Maca de Massagem');

      customerChoiceServiceId = await createService('Corte com Profissional');
      await request(app.getHttpServer())
        .patch(`/services/${customerChoiceServiceId}/resource-requirements`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({ resourceRequirements: [{ type: 'STAFF', selectionMode: 'CUSTOMER_CHOICE' }] })
        .expect(200);
      customerChoiceRequirementId = (
        await ds
          .getRepository(ServiceResourceRequirementEntity)
          .findOneByOrFail({ tenantId: tenantAId, serviceId: customerChoiceServiceId })
      ).id;

      autoAnyServiceId = await createService('Corte Rápido');
      await request(app.getHttpServer())
        .patch(`/services/${autoAnyServiceId}/resource-requirements`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          resourceRequirements: [
            {
              type: 'STAFF',
              selectionMode: 'AUTO_ANY',
              resourcePoolIds: [staffResourceId, staffResourceId2],
            },
          ],
        })
        .expect(200);

      poolServiceId = await createService('Aluguel de Quadra');
      await request(app.getHttpServer())
        .patch(`/services/${poolServiceId}/resource-requirements`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          resourceRequirements: [
            {
              type: 'ROOM',
              selectionMode: 'AUTO_FUNGIBLE_POOL',
              resourcePoolIds: [roomResourceId, roomResourceId2],
            },
          ],
        })
        .expect(200);

      leggedServiceId = await createService('Jornada Spa');
      await request(app.getHttpServer())
        .put(`/services/${leggedServiceId}/legs`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          legs: [
            {
              legIndex: 0,
              name: 'Sauna',
              durationMinutes: 15,
              resourceRequirements: [
                { type: 'ROOM', selectionMode: 'AUTO_ANY', resourcePoolIds: [legRoomResourceId] },
              ],
            },
            {
              legIndex: 1,
              name: 'Massagem',
              durationMinutes: 20,
              resourceRequirements: [
                {
                  type: 'EQUIPMENT',
                  selectionMode: 'AUTO_ANY',
                  resourcePoolIds: [legEquipmentResourceId],
                },
              ],
            },
          ],
        })
        .expect(200);
    });

    it('CUSTOMER_CHOICE: persists a resolved resource_occupancy row for the chosen resource', async () => {
      await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: resolutionScheduledAt,
          serviceIds: [customerChoiceServiceId],
          resourceSelections: [
            { requirementId: customerChoiceRequirementId, resourceId: staffResourceId },
          ],
        })
        .expect(201);

      const occupancyRows = await ds
        .getRepository(ResourceOccupancyEntity)
        .find({ where: { tenantId: tenantAId, resourceId: staffResourceId } });
      expect(occupancyRows.length).toBeGreaterThan(0);
    });

    it("CUSTOMER_CHOICE: rejects a resourceSelections entry naming another tenant's resource", async () => {
      const otherTenantResourceId = await createResource('STAFF', 'Fora do Tenant', tenantBId);

      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(21, 13),
          serviceIds: [customerChoiceServiceId],
          resourceSelections: [
            { requirementId: customerChoiceRequirementId, resourceId: otherTenantResourceId },
          ],
        })
        .expect(422);

      expect(body.code).toBe('BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE');
    });

    it('CUSTOMER_CHOICE: rejects a requirement id no requested service holds with 422', async () => {
      const otherServiceRequirement = await ds
        .getRepository(ServiceResourceRequirementEntity)
        .findOneByOrFail({ tenantId: tenantAId, serviceId: autoAnyServiceId });

      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(21, 13),
          serviceIds: [customerChoiceServiceId],
          resourceSelections: [
            { requirementId: otherServiceRequirement.id, resourceId: staffResourceId },
          ],
        })
        .expect(422);

      expect(body.code).toBe('BOOKING_RESOURCE_REQUIREMENT_UNKNOWN');
    });

    it('CUSTOMER_CHOICE: rejects the removed by-type pick with a 400', async () => {
      await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(21, 13),
          serviceIds: [customerChoiceServiceId],
          resourceSelections: [
            {
              serviceId: customerChoiceServiceId,
              legIndex: null,
              resourceType: 'STAFF',
              resourceId: staffResourceId,
            },
          ],
        })
        .expect(400);
    });

    it('CUSTOMER_CHOICE: rejects with no resourceSelections entry for the requirement', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(22, 13),
          serviceIds: [customerChoiceServiceId],
        })
        .expect(422);

      expect(body.code).toBe('BOOKING_RESOURCE_SELECTION_REQUIRED');
    });

    it('AUTO_ANY: reveals the assigned resource name in the response', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(23, 13),
          serviceIds: [autoAnyServiceId],
        })
        .expect(201);

      expect(body.lines[0].assignedResourceName).toBeTruthy();
    });

    it('AUTO_FUNGIBLE_POOL: never reveals resource identity in the response', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(24, 13),
          serviceIds: [poolServiceId],
        })
        .expect(201);

      expect(body.lines[0].assignedResourceName).toBeUndefined();
    });

    it('legged service: response includes the full itinerary', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(25, 13),
          serviceIds: [leggedServiceId],
        })
        .expect(201);

      expect(body.lines[0].itinerary).toHaveLength(2);
      expect(body.lines[0].itinerary[0].legIndex).toBe(0);
      expect(body.lines[0].itinerary[1].legIndex).toBe(1);
    });

    it('legged service: the persisted line and booking duration equal the legs span, not the Details duration', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(27, 13),
          serviceIds: [leggedServiceId],
        })
        .expect(201);

      // 15 + 20 (the service was created with a 30 min Details duration)
      expect(body.lines[0].durationMinsAtBooking).toBe(35);
      expect(body.totalDurationMins).toBe(35);
    });

    it('a legged service after another line starts where that line ends (back-to-back cursor)', async () => {
      const start = openSlotAt(26, 13);
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: start,
          serviceIds: [autoAnyServiceId, leggedServiceId],
        })
        .expect(201);

      const fixedMinutes = body.lines[0].durationMinsAtBooking as number;
      const [first, second] = body.lines[1].itinerary as { legIndex: number; startsAt: string }[];
      expect(new Date(first.startsAt).getTime()).toBe(
        new Date(start).getTime() + fixedMinutes * 60_000,
      );
      expect(first.legIndex).toBe(0);
      expect(second.legIndex).toBe(1);
      expect(body.totalDurationMins).toBe(fixedMinutes + 35);
    });

    describe('GET /bookings/:id — resources and itinerary (M23-S47)', () => {
      const detail = (id: string, tenantId = tenantAId, role: 'MANAGER' | 'STAFF' = 'MANAGER') =>
        request(app.getHttpServer())
          .get(`/bookings/${id}`)
          .set(actorHeaders(tenantId, STAFF_ID, role));

      it('returns the chosen resource with its origin, and tenant B cannot read the booking', async () => {
        const { body: created } = await request(app.getHttpServer())
          .post('/bookings')
          .set(guestHeaders(tenantAId))
          .send({
            ...validBody(),
            scheduledAt: openSlotAt(41, 13),
            serviceIds: [customerChoiceServiceId],
            resourceSelections: [
              { requirementId: customerChoiceRequirementId, resourceId: staffResourceId },
            ],
          })
          .expect(201);

        const { body } = await detail(created.bookingId).expect(200);

        expect(body.resources).toEqual([
          expect.objectContaining({
            resourceType: 'STAFF',
            resourceName: 'Ana Souza',
            origin: 'CUSTOMER_CHOICE',
            quantity: null,
          }),
        ]);
        expect(body.itinerary).toEqual([]);
        await detail(created.bookingId, tenantBId).expect(404);
      });

      it('a booking made before an edit of its service still resolves its assignment after the service is edited', async () => {
        const { body: created } = await request(app.getHttpServer())
          .post('/bookings')
          .set(guestHeaders(tenantAId))
          .send({
            ...validBody(),
            scheduledAt: openSlotAt(44, 13),
            serviceIds: [customerChoiceServiceId],
            resourceSelections: [
              { requirementId: customerChoiceRequirementId, resourceId: staffResourceId },
            ],
          })
          .expect(201);
        const { body: before } = await detail(created.bookingId).expect(200);
        const lineIds = (
          await ds.getRepository(BookingLineEntity).find({
            where: { tenantId: tenantAId, bookingId: created.bookingId },
          })
        ).map((line) => line.lineId);
        const assignmentsOf = async () =>
          (
            await ds.getRepository(BookingLineResourceAssignmentEntity).find({
              where: { tenantId: tenantAId, resourceId: staffResourceId },
            })
          )
            .filter((row) => lineIds.includes(row.bookingLineId))
            .map((row) => [row.id, row.resourceId, row.resourceType, row.requirementId]);
        const assignmentsBefore = await assignmentsOf();
        expect(assignmentsBefore).toHaveLength(1);

        const { body: service } = await request(app.getHttpServer())
          .get(`/services/${customerChoiceServiceId}`)
          .set(actorHeaders(tenantAId, ACTOR_ID))
          .expect(200);
        await request(app.getHttpServer())
          .patch(`/services/${customerChoiceServiceId}/resource-requirements`)
          .set(actorHeaders(tenantAId, ACTOR_ID))
          .send({
            resourceRequirements: [
              {
                id: service.resourceRequirements[0].id,
                label: 'Stylist',
                type: 'STAFF',
                selectionMode: 'CUSTOMER_CHOICE',
              },
            ],
          })
          .expect(200);

        const { body: after } = await detail(created.bookingId).expect(200);
        // The assignment still resolves by its requirement id; only the label the edit gave it shows.
        expect(after.resources).toEqual(
          before.resources.map((row: object) => ({ ...row, requirementLabel: 'Stylist' })),
        );
        expect(await assignmentsOf()).toEqual(assignmentsBefore);
      });

      it('shows a fungible pool as a quantity without naming the unit', async () => {
        const { body: created } = await request(app.getHttpServer())
          .post('/bookings')
          .set(guestHeaders(tenantAId))
          .send({
            ...validBody(),
            scheduledAt: openSlotAt(42, 13),
            serviceIds: [poolServiceId],
          })
          .expect(201);

        const { body } = await detail(created.bookingId).expect(200);

        expect(body.resources).toEqual([
          expect.objectContaining({ resourceType: 'ROOM', resourceName: null, quantity: 1 }),
        ]);
      });

      it('lists a legged booking in leg order with times, and keeps the legs without times once cancelled', async () => {
        const { body: created } = await request(app.getHttpServer())
          .post('/bookings')
          .set(guestHeaders(tenantAId))
          .send({
            ...validBody(),
            scheduledAt: openSlotAt(43, 13),
            serviceIds: [leggedServiceId],
          })
          .expect(201);

        const { body: live } = await detail(created.bookingId).expect(200);
        expect(live.itinerary.map((leg: { legIndex: number }) => leg.legIndex)).toEqual([0, 1]);
        expect(live.itinerary[0]).toMatchObject({ legName: 'Sauna', resourceName: 'Sala Spa' });
        expect(live.itinerary[0].startsAt).not.toBeNull();

        await request(app.getHttpServer())
          .patch(`/bookings/${created.bookingId}/cancel-admin`)
          .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
          .send({ reason: 'Equipamento em manutenção' })
          .expect(200);

        const { body: cancelled } = await detail(created.bookingId).expect(200);
        expect(cancelled.itinerary).toHaveLength(2);
        expect(
          cancelled.itinerary.every((leg: { startsAt: string | null }) => leg.startsAt === null),
        ).toBe(true);
        expect(cancelled.cancellation).toMatchObject({
          reason: 'Equipamento em manutenção',
          byCustomer: false,
          actorId: STAFF_ID,
        });
      });
    });
  });

  describe('POST /bookings — variable duration + intake (M23-S02)', () => {
    let variableDurationServiceId: string;
    let intakeServiceId: string;

    async function createService(name: string): Promise<string> {
      const { body } = await request(app.getHttpServer())
        .post('/services')
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          name,
          description: 'Descrição',
          priceAmount: 100,
          durationMinutes: 30,
          loyaltyPointsValue: 5,
          requiresPickupAddress: false,
        })
        .expect(201);
      return body.id as string;
    }

    beforeAll(async () => {
      variableDurationServiceId = await createService('Sala Coworking');
      await request(app.getHttpServer())
        .patch(`/services/${variableDurationServiceId}/booking-policy`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          durationPolicy: 'CUSTOMER_SELECTED',
          durationMinMinutes: 60,
          durationMaxMinutes: 240,
          durationIncrementMinutes: 30,
          pricingPolicy: 'PER_TIME_INCREMENT',
          pricingIncrementMinutes: 60,
          pricePerIncrementAmount: 50,
        })
        .expect(200);

      intakeServiceId = await createService('Sala com Formulário');
      await request(app.getHttpServer())
        .post(`/services/${intakeServiceId}/intake-schema`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          questions: [
            { fieldKey: 'vehiclePlate', label: 'Placa', type: 'FREE_TEXT', required: true },
          ],
          consentText: 'Aceito os termos',
        })
        .expect(201);
    });

    it('persists the customer-selected duration and computed quote, and locks the exact window', async () => {
      const requestScheduledAt = openSlotAt(30, 10);
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: requestScheduledAt,
          serviceIds: [variableDurationServiceId],
          durationMinutes: 90,
        })
        .expect(201);

      expect(body.lines[0].durationMinsAtBooking).toBe(90);
      // 90 minutes / 60-minute pricing increment -> rounds up to 2 increments * 50 = 100
      expect(body.lines[0].priceAtBooking.amount).toBe(100);
      expect(body.totalDurationMins).toBe(90);
    });

    it('GET /services/:id/quote returns exactly the duration and priceAtBooking that POST /bookings persists (M23-S29)', async () => {
      const { body: quote } = await request(app.getHttpServer())
        .get(`/services/${variableDurationServiceId}/quote?durationMinutes=90`)
        .set(guestHeaders(tenantAId))
        .expect(200);

      const { body: booking } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(37, 10),
          serviceIds: [variableDurationServiceId],
          durationMinutes: 90,
        })
        .expect(201);

      expect(quote.price.amount).toBe(booking.lines[0].priceAtBooking.amount);
      expect(quote.price.currency).toBe(booking.lines[0].priceAtBooking.currency);
      expect(quote.durationMinutes).toBe(booking.lines[0].durationMinsAtBooking);
    });

    it('422s when durationMinutes is omitted for a CUSTOMER_SELECTED service', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(31, 10),
          serviceIds: [variableDurationServiceId],
        })
        .expect(422);

      expect(body.code).toBe('BOOKING_DURATION_OUT_OF_RANGE');
    });

    it('snapshots intake answers immutably even after the service schema is later updated', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(32, 10),
          serviceIds: [intakeServiceId],
          intakeAnswers: { vehiclePlate: 'ABC1D23' },
          consentAccepted: true,
        })
        .expect(201);

      // Republish a new version — the already-submitted booking's snapshot must stay on v1.
      await request(app.getHttpServer())
        .post(`/services/${intakeServiceId}/intake-schema`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          questions: [
            { fieldKey: 'differentField', label: 'Outro', type: 'FREE_TEXT', required: true },
          ],
          consentText: 'v2',
        })
        .expect(201);

      const savedBooking = await ds
        .getRepository(BookingEntity)
        .findOneByOrFail({ id: created.bookingId as string });
      expect(savedBooking.intakeSchemaVersion).toBe(1);
      expect(savedBooking.intakeAnswers).toEqual({ vehiclePlate: 'ABC1D23' });

      // M23-S47: the detail still labels the answer with the version the booking was made on.
      const { body: detail } = await request(app.getHttpServer())
        .get(`/bookings/${created.bookingId}`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);
      expect(detail.intake).toMatchObject({
        schemaVersion: 1,
        answers: [
          { fieldKey: 'vehiclePlate', label: 'Placa', type: 'FREE_TEXT', value: 'ABC1D23' },
        ],
      });
      expect(detail.intake.consentAcceptedAt).not.toBeNull();
    });

    it('422s when a required intake answer is missing', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(33, 10),
          serviceIds: [intakeServiceId],
          intakeAnswers: {},
          consentAccepted: true,
        })
        .expect(422);

      expect(body.code).toBe('BOOKING_INTAKE_ANSWER_MISSING');
    });

    it('422s when the basket includes two variable services', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(34, 10),
          serviceIds: [variableDurationServiceId, intakeServiceId],
          durationMinutes: 60,
        })
        .expect(422);

      expect(body.code).toBe('BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES');
    });
  });

  describe('PATCH /bookings/:id/cancel-customer', () => {
    let cancelCustomerId: string;

    beforeAll(async () => {
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-cancel-customer')
        .withEmail('cancel-customer@booking.test')
        .withName('Cancel Customer')
        .withPhone('+5531944444444')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      cancelCustomerId = customer.id;
    });

    it('cancels a PENDING booking with no time restriction → CANCELLED', async () => {
      // the next bookable half hour — inside any window, but PENDING so no check
      const nearFuture = nextOpenInstant();
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: nearFuture, serviceIds: [serviceId] })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .expect(200);

      expect(body.status).toBe('CANCELLED');
      expect(body.bookingId).toBe(created.bookingId);

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: created.bookingId, tenantId: tenantAId } });
      expect(row!.status).toBe('CANCELLED');
      expect(row!.cancelledBy).toBe(cancelCustomerId);
    });

    it('cancels an APPROVED booking with scheduledAt > 48h away → CANCELLED', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(10, 9), serviceIds: [serviceId] })
        .expect(201);

      // approve it first
      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .expect(200);

      expect(body.status).toBe('CANCELLED');
    });

    it('returns 422 when APPROVED booking is inside the 48h cancellation window', async () => {
      // the second bookable half hour from now — inside the default 48h window
      const nearFuture = nextOpenInstant(1);
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: nearFuture, serviceIds: [serviceId] })
        .expect(201);

      // approve it — now window check applies
      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 403 when caller is not the booking owner', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(15, 9), serviceIds: [serviceId] })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, ACTOR_ID, 'CUSTOMER'))
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('returns 422 when booking is already CANCELLED', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(16, 9), serviceIds: [serviceId] })
        .expect(201);

      // cancel once
      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .expect(200);

      // attempt again
      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009999/cancel-customer')
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('tenant isolation: cannot cancel a booking from tenantB', async () => {
      const svcB = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withName('Serviço B Cancel')
        .withPriceAmount('80.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcB);

      const customerB = new CustomerEntityBuilder()
        .withTenantId(tenantBId)
        .withGoogleOAuthId('google-sub-cancel-b')
        .withEmail('cancel-customer-b@booking.test')
        .withName('Cancel Customer B')
        .withPhone('+5531933333333')
        .build();
      await ds.getRepository(CustomerEntity).save(customerB);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantBId, customerB.id, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(17, 9), serviceIds: [svcB.id] })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, cancelCustomerId, 'CUSTOMER'))
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('per-service cancellation window override (TD66-S0)', () => {
    let overrideCustomerId: string;
    let longOverrideServiceId: string;
    let zeroOverrideServiceId: string;

    beforeAll(async () => {
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-cancel-override')
        .withEmail('cancel-override@booking.test')
        .withName('Cancel Override Customer')
        .withPhone('+5531944440000')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      overrideCustomerId = customer.id;

      const longOverride = new ServiceEntityBuilder()
        .withTenantId(tenantAId)
        .withName('Serviço Cancelamento 720h')
        .withPriceAmount('100.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .withCancellationWindowHoursOverride(720)
        .build();
      const zeroOverride = new ServiceEntityBuilder()
        .withTenantId(tenantAId)
        .withName('Serviço Cancelamento 0h')
        .withPriceAmount('100.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .withCancellationWindowHoursOverride(0)
        .build();
      await ds.getRepository(ServiceEntity).save([longOverride, zeroOverride]);
      longOverrideServiceId = longOverride.id;
      zeroOverrideServiceId = zeroOverride.id;
    });

    async function createApproved(serviceIdToBook: string, at: string): Promise<string> {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, overrideCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: at, serviceIds: [serviceIdToBook] })
        .expect(201);
      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);
      return created.bookingId as string;
    }

    it('refuses a cancellation outside the tenant 48h window but inside a longer service override', async () => {
      const at = openSlotAt(12, 13); // > 48h away, well inside the 720h override
      const bookingId = await createApproved(longOverrideServiceId, at);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, overrideCustomerId, 'CUSTOMER'))
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('allows a cancellation inside the tenant 48h window when the service override is 0', async () => {
      const bookingId = await createApproved(zeroOverrideServiceId, nextOpenInstant(4));

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/cancel-customer`)
        .set(actorHeaders(tenantAId, overrideCustomerId, 'CUSTOMER'))
        .expect(200);

      expect(body.status).toBe('CANCELLED');
    });

    it('returns a cancellableUntil from the override on the detail and the list, matching the server check', async () => {
      const at = openSlotAt(13, 13);
      const bookingId = await createApproved(longOverrideServiceId, at);
      const expected = new Date(at).getTime() - 720 * 60 * 60_000;

      const { body: detail } = await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(actorHeaders(tenantAId, overrideCustomerId, 'CUSTOMER'))
        .expect(200);
      const { body: list } = await request(app.getHttpServer())
        .get('/bookings')
        .query({ limit: 100 })
        .set(actorHeaders(tenantAId, overrideCustomerId, 'CUSTOMER'))
        .expect(200);

      expect(new Date(detail.cancellableUntil).getTime()).toBe(expected);
      const listed = (list.items as Array<{ id: string; cancellableUntil: string }>).find(
        (item) => item.id === bookingId,
      );
      expect(listed?.cancellableUntil).toBe(detail.cancellableUntil);
    });
  });

  describe('PATCH /bookings/:id/cancel-admin', () => {
    it('cancels a PENDING booking → CANCELLED, sets cancelledBy and isBusiness=true', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(20, 9) })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({})
        .expect(200);

      expect(body.status).toBe('CANCELLED');
      expect(body.bookingId).toBe(created.bookingId);

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: created.bookingId, tenantId: tenantAId } });
      expect(row!.status).toBe('CANCELLED');
      expect(row!.cancelledBy).toBe(STAFF_ID);
    });

    it('cancels an APPROVED booking — admin bypasses any cancellation window', async () => {
      // Use a static far-future date to avoid slot conflicts with other tests
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(25, 9) })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({})
        .expect(200);

      expect(body.status).toBe('CANCELLED');
    });

    it('cancels with optional reason and persists it', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(21, 9) })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ reason: 'Staff unavailable' })
        .expect(200);

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: created.bookingId, tenantId: tenantAId } });
      expect(row!.cancellationReason).toBe('Staff unavailable');
    });

    it('returns 422 when booking is COMPLETED (terminal state)', async () => {
      // Insert a COMPLETED booking directly — PATCH /complete is part of UC-009 (not yet implemented)
      const completedBooking = new BookingEntityBuilder()
        .withTenantId(tenantAId)
        .withStatus('COMPLETED')
        .withScheduledAt(new Date(openSlotAt(22, 9)))
        .build();
      await ds.getRepository(BookingEntity).save(completedBooking);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${completedBooking.id}/cancel-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({})
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009998/cancel-admin')
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({})
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 403 when no staff role headers are provided', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(23, 9) })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-admin`)
        .set(guestHeaders(tenantAId))
        .send({})
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('tenant isolation: cannot cancel a booking from tenantB', async () => {
      const svcB = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withName('Serviço B Admin Cancel')
        .withPriceAmount('80.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcB);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantBId))
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(24, 9),
          serviceIds: [svcB.id],
        })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/cancel-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({})
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('PATCH /bookings/:id/approve', () => {
    it('approves a PENDING booking → status APPROVED', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(10, 9) })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      expect(body.status).toBe('APPROVED');
      expect(body.bookingId).toBe(created.bookingId);
      expect(body.approvedAt).toBeDefined();

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: created.bookingId, tenantId: tenantAId } });
      expect(row!.status).toBe('APPROVED');
      expect(row!.approvedBy).toBe(STAFF_ID);
    });

    it('returns 409 when slot is already taken by another APPROVED booking', async () => {
      const conflictScheduledAt = openSlotAt(11, 10);

      // Create both bookings while slot is still free (both PENDING)
      const { body: first } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: conflictScheduledAt })
        .expect(201);

      const { body: second } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: conflictScheduledAt })
        .expect(201);

      // Approve first — slot is now taken
      await request(app.getHttpServer())
        .patch(`/bookings/${first.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      // Second approval should conflict
      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${second.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(409);

      expect(body.status).toBe(409);
    });

    it('serializes concurrent approvals for the same slot so exactly one succeeds', async () => {
      // Own day (not futureDate(11)) — the prior test's 10:00 APPROVED booking occupies
      // 10:00-11:30 (30min service + 60min default buffer), which would otherwise collide with
      // an 11:00 slot on the same day.
      const conflictScheduledAt = openSlotAt(31, 11);

      const { body: first } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: conflictScheduledAt })
        .expect(201);

      const { body: second } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: conflictScheduledAt })
        .expect(201);

      const [firstApproval, secondApproval] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/bookings/${first.bookingId}/approve`)
          .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER')),
        request(app.getHttpServer())
          .patch(`/bookings/${second.bookingId}/approve`)
          .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER')),
      ]);

      const statuses = [firstApproval.status, secondApproval.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const approvedRows = await ds.getRepository(BookingEntity).find({
        where: {
          tenantId: tenantAId,
          status: 'APPROVED',
          scheduledAt: new Date(conflictScheduledAt),
        },
      });
      expect(approvedRows).toHaveLength(1);
    });

    it('returns 422 when trying to approve an already-APPROVED booking', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(12, 9) })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009999/approve')
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 403 when no role headers are provided', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(13, 9) })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(guestHeaders(tenantAId))
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('tenant isolation: cannot approve booking from tenantB', async () => {
      const svcB = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withName('Serviço B')
        .withPriceAmount('80.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcB);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantBId))
        .send({
          ...validBody(),
          serviceIds: [svcB.id],
          scheduledAt: openSlotAt(14, 9),
        })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('POST /bookings/authenticated', () => {
    let customerId: string;

    beforeAll(async () => {
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withEmail('cliente@auth-booking.test')
        .withName('Cliente Auth')
        .withPhone('+5531988888888')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      customerId = customer.id;
    });

    const authBody = () => ({
      scheduledAt,
      serviceIds: [serviceId],
    });

    it('creates a PENDING CUSTOMER booking with customerId set', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, customerId, 'CUSTOMER'))
        .send(authBody())
        .expect(201);

      expect(body.bookingId).toBeDefined();
      expect(body.status).toBe('PENDING');
      expect(body.lines).toHaveLength(1);

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: body.bookingId, tenantId: tenantAId } });
      expect(row).not.toBeNull();
      expect(row!.type).toBe('CUSTOMER');
      expect(row!.customerId).toBe(customerId);
      expect(row!.contactEmail).toBe('cliente@auth-booking.test');
      expect(row!.contactName).toBe('Cliente Auth');
    });

    it('returns 422 when customer has no phone', async () => {
      const noPhoneCustomer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-nophone-booking')
        .withEmail('nophone@auth-booking.test')
        .withName('Sem Telefone')
        .withPhone(null)
        .build();
      await ds.getRepository(CustomerEntity).save(noPhoneCustomer);

      const { body } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, noPhoneCustomer.id, 'CUSTOMER'))
        .send(authBody())
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 404 when customerId in context does not match any customer', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, '00000000-0000-4000-8000-000000009999', 'CUSTOMER'))
        .send(authBody())
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('tenant isolation: booking is not visible from tenantB', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, customerId, 'CUSTOMER'))
        .send({ ...authBody(), scheduledAt: openSlotAt(3, 14) })
        .expect(201);

      const wrongTenant = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: body.bookingId, tenantId: tenantBId } });
      expect(wrongTenant).toBeNull();
    });
  });

  describe('PATCH /bookings/:id/submit-info', () => {
    let submitCustomerId: string;

    beforeAll(async () => {
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-submit-info')
        .withEmail('submit-info-customer@booking.test')
        .withName('Submit Info Customer')
        .withPhone('+5531977777777')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      submitCustomerId = customer.id;
    });

    const infoMessage = 'Por favor envie mais fotos do veículo antes do serviço';

    it('transitions INFO_REQUESTED → PENDING and returns 200 shape', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, submitCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(5, 10), serviceIds: [serviceId] })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/request-info`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ message: infoMessage })
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info`)
        .set(actorHeaders(tenantAId, submitCustomerId, 'CUSTOMER'))
        .send({ response: 'Aqui estão as informações solicitadas' })
        .expect(200);

      expect(body.status).toBe('PENDING');
      expect(body.bookingId).toBe(created.bookingId);
      expect(body.infoSubmittedAt).toBeDefined();

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: created.bookingId, tenantId: tenantAId } });
      expect(row!.status).toBe('PENDING');
    });

    it('returns 403 when caller is not the booking owner', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, submitCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(5, 11), serviceIds: [serviceId] })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/request-info`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ message: infoMessage })
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info`)
        .set(actorHeaders(tenantAId, ACTOR_ID, 'CUSTOMER'))
        .send({ response: 'Informações enviadas' })
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('returns 422 when booking is not INFO_REQUESTED', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, submitCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(5, 12), serviceIds: [serviceId] })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info`)
        .set(actorHeaders(tenantAId, submitCustomerId, 'CUSTOMER'))
        .send({ response: 'Informações enviadas' })
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009999/submit-info')
        .set(actorHeaders(tenantAId, submitCustomerId, 'CUSTOMER'))
        .send({ response: 'Informações enviadas' })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('tenant isolation: cannot submit info for a booking from tenantB (returns 404)', async () => {
      const svcB = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withName('Serviço B Submit')
        .withPriceAmount('80.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcB);

      const customerB = new CustomerEntityBuilder()
        .withTenantId(tenantBId)
        .withGoogleOAuthId('google-sub-submit-b')
        .withEmail('submit-customer-b@booking.test')
        .withName('Customer B')
        .withPhone('+5531966666666')
        .build();
      await ds.getRepository(CustomerEntity).save(customerB);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantBId, customerB.id, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(6, 10), serviceIds: [svcB.id] })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/request-info`)
        .set(actorHeaders(tenantBId, STAFF_ID, 'MANAGER'))
        .send({ message: infoMessage })
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info`)
        .set(actorHeaders(tenantAId, submitCustomerId, 'CUSTOMER'))
        .send({ response: 'Informações enviadas' })
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('PATCH /bookings/:id/submit-info/guest', () => {
    const contactEmail = 'joao@example.com';
    const validResponse = 'Aqui estão as informações solicitadas';
    const infoMessage = 'Por favor envie mais fotos do veículo antes do serviço';

    it('transitions INFO_REQUESTED → PENDING for a GUEST booking and returns 200 shape', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), contactEmail, scheduledAt: openSlotAt(7, 10) })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/request-info`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ message: infoMessage })
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info/guest`)
        .set(guestHeaders(tenantAId))
        .send({ contactEmail, response: validResponse })
        .expect(200);

      expect(body.status).toBe('PENDING');
      expect(body.bookingId).toBe(created.bookingId);
      expect(body.infoSubmittedAt).toBeDefined();

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: created.bookingId, tenantId: tenantAId } });
      expect(row!.status).toBe('PENDING');
    });

    it('returns 403 when booking has a customerId (is a CUSTOMER booking)', async () => {
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-guest-submit')
        .withEmail('guest-submit-customer@booking.test')
        .withName('Guest Submit Customer')
        .withPhone('+5531955555555')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, customer.id, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(7, 11), serviceIds: [serviceId] })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/request-info`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ message: infoMessage })
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info/guest`)
        .set(guestHeaders(tenantAId))
        .send({ contactEmail: customer.email, response: validResponse })
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('returns 422 when booking is not INFO_REQUESTED', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), contactEmail, scheduledAt: openSlotAt(7, 12) })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info/guest`)
        .set(guestHeaders(tenantAId))
        .send({ contactEmail, response: validResponse })
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009999/submit-info/guest')
        .set(guestHeaders(tenantAId))
        .send({ contactEmail, response: validResponse })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('tenant isolation: cannot submit guest info for a booking from tenantB (returns 404)', async () => {
      const svcB2 = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withName('Serviço B Guest Submit')
        .withPriceAmount('80.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcB2);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantBId))
        .send({
          ...validBody(),
          contactEmail,
          serviceIds: [svcB2.id],
          scheduledAt: openSlotAt(8, 10),
        })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/request-info`)
        .set(actorHeaders(tenantBId, STAFF_ID, 'MANAGER'))
        .send({ message: infoMessage })
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/submit-info/guest`)
        .set(guestHeaders(tenantAId))
        .send({ contactEmail, response: validResponse })
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('GET /bookings', () => {
    let listTenantId: string;
    let listCustomerId: string;

    beforeAll(async () => {
      const { body: lt } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'List Tenant',
          slug: 'list-tenant-bookings',
          adminEmail: 'list@bookings.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      listTenantId = lt.tenantId as string;

      const svc = new ServiceEntityBuilder()
        .withTenantId(listTenantId)
        .withName('Serviço Lista')
        .withPriceAmount('100.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);

      const customer = new CustomerEntityBuilder()
        .withTenantId(listTenantId)
        .withEmail('list-customer@bookings.test')
        .withName('Cliente Lista')
        .withPhone('+5531911111111')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      listCustomerId = customer.id;

      await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(listTenantId, listCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(20, 9), serviceIds: [svc.id] })
        .expect(201);

      await request(app.getHttpServer())
        .post('/bookings')
        .set({ 'x-tenant-id': listTenantId, 'x-correlation-id': 'list-test-guest' })
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(21, 9),
          serviceIds: [svc.id],
        })
        .expect(201);
    });

    it('STAFF sees all bookings for tenant', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/bookings')
        .set(actorHeaders(listTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      expect(body.items.length).toBeGreaterThanOrEqual(2);
      expect(body.pagination).toBeDefined();
      expect(body.pagination.total).toBeGreaterThanOrEqual(2);
      expect(typeof body.pagination.hasMore).toBe('boolean');
    });

    it('STAFF filters by status', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/bookings?status=PENDING')
        .set(actorHeaders(listTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      for (const item of body.items as { status: string }[]) {
        expect(item.status).toBe('PENDING');
      }
    });

    it('CUSTOMER sees only own bookings', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/bookings')
        .set(actorHeaders(listTenantId, listCustomerId, 'CUSTOMER'))
        .expect(200);

      for (const item of body.items as { customerId: string }[]) {
        expect(item.customerId).toBe(listCustomerId);
      }
    });

    it('response includes lineSummary and pagination shape', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/bookings?limit=1&offset=0')
        .set(actorHeaders(listTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      expect(body.items).toHaveLength(1);
      expect(body.items[0].lineSummary).toBeDefined();
      expect(body.items[0].totalPrice.amount).toBeDefined();
      expect(body.items[0].totalPrice.currency).toBe('BRL');
      expect(body.pagination.limit).toBe(1);
      expect(body.pagination.offset).toBe(0);
    });

    it('tenant isolation: STAFF from tenantA cannot see listTenant bookings', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/bookings')
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const ids = (body.items as { id: string }[]).map((i) => i.id);
      const { body: ltBody } = await request(app.getHttpServer())
        .get('/bookings')
        .set(actorHeaders(listTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);
      const ltIds = (ltBody.items as { id: string }[]).map((i) => i.id);

      for (const id of ltIds) {
        expect(ids).not.toContain(id);
      }
    });
  });

  describe('GET /bookings/:id', () => {
    let detailTenantId: string;
    let detailCustomerId: string;
    let ownBookingId: string;
    let otherBookingId: string;
    let detailServiceId: string;
    let detailServicePickupId: string;

    beforeAll(async () => {
      const { body: dt } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Detail Tenant',
          slug: 'detail-tenant-bookings',
          adminEmail: 'detail@bookings.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      detailTenantId = dt.tenantId as string;

      const svc = new ServiceEntityBuilder()
        .withTenantId(detailTenantId)
        .withName('Serviço Detalhe')
        .withPriceAmount('150.00')
        .withDurationMinutes(45)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);
      detailServiceId = svc.id;

      const svcPickup = new ServiceEntityBuilder()
        .withTenantId(detailTenantId)
        .withName('Coleta Detalhe')
        .withPriceAmount('50.00')
        .withDurationMinutes(20)
        .withRequiresPickupAddress(true)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcPickup);
      detailServicePickupId = svcPickup.id;

      const customer = new CustomerEntityBuilder()
        .withTenantId(detailTenantId)
        .withEmail('detail-customer@bookings.test')
        .withName('Cliente Detalhe')
        .withPhone('+5531922222222')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      detailCustomerId = customer.id;

      const { body: ownBooking } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(detailTenantId, detailCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(25, 9), serviceIds: [svc.id] })
        .expect(201);
      ownBookingId = ownBooking.bookingId as string;

      const { body: other } = await request(app.getHttpServer())
        .post('/bookings')
        .set({ 'x-tenant-id': detailTenantId, 'x-correlation-id': 'detail-test-other' })
        .send({
          ...validBody(),
          scheduledAt: openSlotAt(26, 9),
          serviceIds: [svc.id],
        })
        .expect(201);
      otherBookingId = other.bookingId as string;
    });

    it('STAFF gets full booking detail', async () => {
      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${ownBookingId}`)
        .set(actorHeaders(detailTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      expect(body.id).toBe(ownBookingId);
      expect(body.lines).toBeDefined();
      expect(body.lines[0].lineId).toBeDefined();
      expect(body.lines[0].durationMinsAtBooking).toBe(45);
      expect(body.totalPrice.amount).toBeDefined();
      expect(body.totalPrice.currency).toBe('BRL');
    });

    it('CUSTOMER gets own booking detail', async () => {
      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${ownBookingId}`)
        .set(actorHeaders(detailTenantId, detailCustomerId, 'CUSTOMER'))
        .expect(200);

      expect(body.id).toBe(ownBookingId);
      expect(body.customerId).toBe(detailCustomerId);
    });

    it("CUSTOMER gets 404 for another customer's booking", async () => {
      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${otherBookingId}`)
        .set(actorHeaders(detailTenantId, detailCustomerId, 'CUSTOMER'))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 404 for non-existent booking', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/bookings/00000000-0000-4000-8000-000000009999')
        .set(actorHeaders(detailTenantId, STAFF_ID, 'MANAGER'))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('tenant isolation: STAFF from tenantA cannot get booking from detailTenant', async () => {
      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${ownBookingId}`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns contactAddress when provided at creation', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set({ 'x-tenant-id': detailTenantId, 'x-correlation-id': 'detail-test-address' })
        .send({
          ...validBody(),
          serviceIds: [detailServicePickupId],
          scheduledAt: openSlotAt(27, 9),
          contactAddress: {
            street: 'Rua das Flores',
            number: '10',
            neighborhood: 'Centro',
            city: 'Belo Horizonte',
            state: 'MG',
            zipCode: '30100000',
          },
          pickupAddress: {
            street: 'Rua das Flores',
            number: '10',
            neighborhood: 'Centro',
            city: 'Belo Horizonte',
            state: 'MG',
            zipCode: '30100000',
          },
        })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${created.bookingId}`)
        .set(actorHeaders(detailTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      expect(body.contactAddress).not.toBeNull();
      expect(body.contactAddress.city).toBe('Belo Horizonte');
    });

    it('returns approvedAt, approvedBy and signed beforeServicePhotoUrls after approval', async () => {
      const tmpPath = `tmp/${detailTenantId}/upload-detail/car.jpg`;
      storageService.markAsUploaded(tmpPath);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set({ 'x-tenant-id': detailTenantId, 'x-correlation-id': 'detail-test-approve' })
        .send({
          ...validBody(),
          serviceIds: [detailServiceId],
          scheduledAt: openSlotAt(28, 9),
          beforeServicePhotoUrls: [tmpPath],
        })
        .expect(201);
      const permanentPath = `tenants/${detailTenantId}/bookings/${created.bookingId}/upload-detail/car.jpg`;

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(detailTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${created.bookingId}`)
        .set(actorHeaders(detailTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      expect(body.approvedAt).not.toBeNull();
      expect(new Date(body.approvedAt).toISOString()).toBe(body.approvedAt);
      expect(body.approvedBy).toBe(STAFF_ID);
      expect(body.beforeServicePhotoUrls).toHaveLength(1);
      expect(body.beforeServicePhotoUrls[0]).not.toBe(permanentPath);
      expect(body.beforeServicePhotoUrls[0]).toContain(permanentPath);
    });

    it('returns rejectionReason after rejection', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set({ 'x-tenant-id': detailTenantId, 'x-correlation-id': 'detail-test-reject' })
        .send({
          ...validBody(),
          serviceIds: [detailServiceId],
          scheduledAt: openSlotAt(29, 9),
        })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/reject`)
        .set(actorHeaders(detailTenantId, STAFF_ID, 'MANAGER'))
        .send({ reason: 'Cliente não confirmou disponibilidade' })
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${created.bookingId}`)
        .set(actorHeaders(detailTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      expect(body.rejectionReason).toBe('Cliente não confirmou disponibilidade');
    });
  });

  describe('PATCH /bookings/:id/reschedule-admin', () => {
    const rescheduleSlot = openSlotAt(40, 9);
    const newSlot = openSlotAt(41, 10);

    async function createApprovedBooking(scheduledAt: string) {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      return created.bookingId as string;
    }

    it('reschedules an APPROVED booking → returns 200 with updated scheduledAt', async () => {
      const bookingId = await createApprovedBooking(rescheduleSlot);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: newSlot })
        .expect(200);

      expect(body.bookingId).toBe(bookingId);
      expect(body.status).toBe('APPROVED');
      expect(body.scheduledAt).toBe(new Date(newSlot).toISOString());
    });

    it('persists new scheduledAt and optional adminNotes in DB', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(42, 9) })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({
          scheduledAt: openSlotAt(43, 14),
          adminNotes: 'Customer requested change',
        })
        .expect(200);

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: created.bookingId, tenantId: tenantAId } });
      expect(row!.scheduledAt.toISOString()).toBe(new Date(openSlotAt(43, 14)).toISOString());
      expect(row!.adminNotes).toBe('Customer requested change');
    });

    it('returns 422 when booking is PENDING (only APPROVED can be rescheduled)', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(44, 9) })
        .expect(201);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: openSlotAt(45, 10) })
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 422 when newScheduledAt is in the past', async () => {
      const bookingId = await createApprovedBooking(openSlotAt(46, 9));

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: '2020-01-01T10:00:00.000Z' })
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 409 when new slot conflicts with another APPROVED booking', async () => {
      const conflictSlot = openSlotAt(47, 9);
      await createApprovedBooking(conflictSlot);
      const bookingId = await createApprovedBooking(openSlotAt(48, 12));

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: conflictSlot })
        .expect(409);

      expect(body.status).toBe(409);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009997/reschedule-admin')
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: newSlot })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 403 when no role headers are provided', async () => {
      const bookingId = await createApprovedBooking(openSlotAt(49, 9));

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(guestHeaders(tenantAId))
        .send({ scheduledAt: newSlot })
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('tenant isolation: cannot reschedule a booking from another tenant', async () => {
      const { body: tenantBody } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Reschedule Isolation Tenant',
          slug: 'reschedule-isolation',
          adminEmail: 'reschedule@isolation.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const isolationTenantId = tenantBody.tenantId as string;

      const svcIsolation = new ServiceEntityBuilder()
        .withTenantId(isolationTenantId)
        .withName('Serviço Isolation Reschedule')
        .withPriceAmount('80.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcIsolation);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(isolationTenantId))
        .send({
          ...validBody(),
          serviceIds: [svcIsolation.id],
          scheduledAt: openSlotAt(50, 9),
        })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(isolationTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: newSlot })
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('PATCH /bookings/:id/reschedule-customer (M23 Cluster 3, UC-069)', () => {
    let rescheduleCustomerId: string;
    let variableDurationServiceId: string;

    beforeAll(async () => {
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-reschedule-customer')
        .withEmail('reschedule-customer@booking.test')
        .withName('Reschedule Customer')
        .withPhone('+5531955555555')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      rescheduleCustomerId = customer.id;

      const { body: svc } = await request(app.getHttpServer())
        .post('/services')
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          name: 'Sala Coworking Reagendamento',
          description: 'Descrição',
          priceAmount: 50,
          durationMinutes: 30,
          loyaltyPointsValue: 5,
          requiresPickupAddress: false,
        })
        .expect(201);
      variableDurationServiceId = svc.id as string;
      await request(app.getHttpServer())
        .patch(`/services/${variableDurationServiceId}/booking-policy`)
        .set(actorHeaders(tenantAId, ACTOR_ID))
        .send({
          durationPolicy: 'CUSTOMER_SELECTED',
          durationMinMinutes: 30,
          durationMaxMinutes: 120,
          durationIncrementMinutes: 30,
          pricingPolicy: 'PER_TIME_INCREMENT',
          pricingIncrementMinutes: 30,
          pricePerIncrementAmount: 50,
        })
        .expect(200);
    });

    async function createApprovedCustomerBooking(
      scheduledAt: string,
      serviceIds = [serviceId],
      durationMinutes?: number,
    ) {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, rescheduleCustomerId, 'CUSTOMER'))
        .send({ scheduledAt, serviceIds, ...(durationMinutes ? { durationMinutes } : {}) })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      return created.bookingId as string;
    }

    it('reschedules the caller-owned APPROVED booking → 200 with updated scheduledAt', async () => {
      const bookingId = await createApprovedCustomerBooking(openSlotAt(51, 9));

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-customer`)
        .set(actorHeaders(tenantAId, rescheduleCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(52, 10) })
        .expect(200);

      expect(body.bookingId).toBe(bookingId);
      expect(body.status).toBe('APPROVED');
      expect(body.scheduledAt).toBe(new Date(openSlotAt(52, 10)).toISOString());
      expect(body.quoteRevision).toBeUndefined();
    });

    it('returns 403 when the caller is not the booking owner', async () => {
      const bookingId = await createApprovedCustomerBooking(openSlotAt(53, 9));

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-customer`)
        .set(actorHeaders(tenantAId, ACTOR_ID, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(54, 10) })
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('returns 422 when inside the default 48h reschedule window', async () => {
      // The fifth bookable half hour from now: inside the 48h window, but two slots clear of every
      // other now()-relative fixture in this file (the first two) so it does not collide with the
      // shared degenerate LOCATION resource those leave APPROVED/occupied.
      const nearFuture = nextOpenInstant(4);
      const bookingId = await createApprovedCustomerBooking(nearFuture);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-customer`)
        .set(actorHeaders(tenantAId, rescheduleCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(55, 10) })
        .expect(422);

      expect(body.code).toBe('BOOKING_RESCHEDULE_WINDOW_EXPIRED');
    });

    it('durationMinutes change re-quotes the line, records a booking_quote_revisions row, and returns quoteRevision', async () => {
      const bookingId = await createApprovedCustomerBooking(
        openSlotAt(56, 9),
        [variableDurationServiceId],
        30,
      );

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-customer`)
        .set(actorHeaders(tenantAId, rescheduleCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(57, 10), durationMinutes: 90 })
        .expect(200);

      expect(body.quoteRevision).toEqual({
        revisionNo: 1,
        amount: { amount: '150.00', currency: 'BRL' },
      });

      const revisionRow = await ds
        .getRepository(BookingQuoteRevisionEntity)
        .findOne({ where: { bookingId, tenantId: tenantAId } });
      expect(revisionRow).not.toBeNull();
      expect(revisionRow!.revisionNo).toBe(1);
      expect(revisionRow!.amount).toBe('150.00');
      expect(revisionRow!.actorType).toBe('CUSTOMER');
      expect(revisionRow!.actorId).toBe(rescheduleCustomerId);

      const lineRows = await ds.getRepository(BookingLineEntity).find({ where: { bookingId } });
      expect(lineRows[0].durationMinsAtBooking).toBe(90);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009996/reschedule-customer')
        .set(actorHeaders(tenantAId, rescheduleCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(58, 10) })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('serializes concurrent reschedules targeting the same slot so exactly one succeeds, the loser keeps its original scheduledAt', async () => {
      const conflictTarget = openSlotAt(59, 11);
      const firstId = await createApprovedCustomerBooking(openSlotAt(66, 9));
      const secondId = await createApprovedCustomerBooking(openSlotAt(67, 9));

      const [firstReschedule, secondReschedule] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/bookings/${firstId}/reschedule-customer`)
          .set(actorHeaders(tenantAId, rescheduleCustomerId, 'CUSTOMER'))
          .send({ scheduledAt: conflictTarget }),
        request(app.getHttpServer())
          .patch(`/bookings/${secondId}/reschedule-customer`)
          .set(actorHeaders(tenantAId, rescheduleCustomerId, 'CUSTOMER'))
          .send({ scheduledAt: conflictTarget }),
      ]);

      const statuses = [firstReschedule.status, secondReschedule.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      // Proves the release-then-assign-in-one-transaction ordering is safe under a genuine
      // concurrent race (not just the sequential pre-existing-conflict case already covered
      // above): the loser's transaction rolled back entirely, so its original scheduledAt was
      // never actually released.
      const loserId = firstReschedule.status === 409 ? firstId : secondId;
      const loserOriginalScheduledAt =
        firstReschedule.status === 409 ? openSlotAt(66, 9) : openSlotAt(67, 9);
      const loserRow = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: loserId, tenantId: tenantAId } });
      expect(loserRow!.scheduledAt.toISOString()).toBe(
        new Date(loserOriginalScheduledAt).toISOString(),
      );

      const approvedAtTarget = await ds.getRepository(BookingEntity).find({
        where: { tenantId: tenantAId, status: 'APPROVED', scheduledAt: new Date(conflictTarget) },
      });
      expect(approvedAtTarget).toHaveLength(1);
    });
  });

  describe('PATCH /bookings/:id/complete', () => {
    const completeSlot = openSlotAt(60, 9);

    async function createAndApproveBooking(scheduledAt: string) {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);

      return created.bookingId as string;
    }

    async function getLineIds(bookingId: string) {
      const { body } = await request(app.getHttpServer())
        .get(`/bookings/${bookingId}`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);
      return (body.lines as { lineId: string }[]).map((l) => l.lineId);
    }

    it('transitions APPROVED → COMPLETED and returns 200 shape', async () => {
      const bookingId = await createAndApproveBooking(completeSlot);
      const lineIds = await getLineIds(bookingId);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/complete`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({
          lines: lineIds.map((lineId) => ({ lineId, actualPriceCharged: 80 })),
          afterServicePhotoUrls: [],
        })
        .expect(200);

      expect(body.bookingId).toBe(bookingId);
      expect(body.status).toBe('COMPLETED');
      expect(body.completedAt).toBeDefined();
      expect(body.totalActualPrice.amount).toBe(80);
      expect(body.totalActualPrice.currency).toBe('BRL');
    });

    it('persists actualPriceCharged, completedBy, adminNotes in DB', async () => {
      const bookingId = await createAndApproveBooking(openSlotAt(61, 9));
      const lineIds = await getLineIds(bookingId);
      const tmpPath = `tmp/${tenantAId}/upload-1/after.jpg`;
      storageService.markAsUploaded(tmpPath);
      const permanentPath = `tenants/${tenantAId}/bookings/${bookingId}/upload-1/after.jpg`;

      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/complete`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({
          lines: lineIds.map((lineId) => ({ lineId, actualPriceCharged: 75 })),
          afterServicePhotoUrls: [tmpPath],
          adminNotes: 'Looks great',
        })
        .expect(200);

      const row = await ds
        .getRepository(BookingEntity)
        .findOne({ where: { id: bookingId, tenantId: tenantAId } });
      expect(row!.status).toBe('COMPLETED');
      expect(row!.completedBy).toBe(STAFF_ID);
      expect(row!.adminNotes).toBe('Looks great');
      expect(row!.afterServicePhotoUrls).toEqual([permanentPath]);

      const lines = await ds
        .getRepository(BookingLineEntity)
        .find({ where: { bookingId, tenantId: tenantAId } });
      expect(lines[0].actualPriceChargedAmount).toBe('75.00');
    });

    it('returns 422 when booking is PENDING (not APPROVED)', async () => {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantAId))
        .send({ ...validBody(), scheduledAt: openSlotAt(62, 9) })
        .expect(201);
      const lineIds = await getLineIds(created.bookingId as string);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/complete`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({
          lines: lineIds.map((lineId) => ({ lineId, actualPriceCharged: 100 })),
          afterServicePhotoUrls: [],
        })
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 400 when a booking line is missing from the request', async () => {
      const bookingId = await createAndApproveBooking(openSlotAt(63, 9));

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/complete`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ lines: [], afterServicePhotoUrls: [] })
        .expect(400);

      expect(body.status).toBe(400);
    });

    it('returns 404 when booking does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/bookings/00000000-0000-4000-8000-000000009994/complete')
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({
          lines: [{ lineId: '00000000-0000-4000-8000-000000000001', actualPriceCharged: 100 }],
          afterServicePhotoUrls: [],
        })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 403 when no staff role headers are provided', async () => {
      const bookingId = await createAndApproveBooking(openSlotAt(64, 9));
      const lineIds = await getLineIds(bookingId);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/complete`)
        .set(guestHeaders(tenantAId))
        .send({
          lines: lineIds.map((lineId) => ({ lineId, actualPriceCharged: 100 })),
          afterServicePhotoUrls: [],
        })
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('tenant isolation: cannot complete a booking from another tenant → 404', async () => {
      const { body: tenantBody } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Complete Isolation Tenant',
          slug: 'complete-isolation',
          adminEmail: 'complete@isolation.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const isolationTenantId = tenantBody.tenantId as string;

      const svcIsolation = new ServiceEntityBuilder()
        .withTenantId(isolationTenantId)
        .withName('Serviço Isolation Complete')
        .withPriceAmount('90.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(svcIsolation);

      const { body: created } = await request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(isolationTenantId))
        .send({
          ...validBody(),
          serviceIds: [svcIsolation.id],
          scheduledAt: openSlotAt(65, 9),
        })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(isolationTenantId, STAFF_ID, 'MANAGER'))
        .expect(200);

      const lineIds = await (async () => {
        const { body } = await request(app.getHttpServer())
          .get(`/bookings/${created.bookingId}`)
          .set(actorHeaders(isolationTenantId, STAFF_ID, 'MANAGER'))
          .expect(200);
        return (body.lines as { lineId: string }[]).map((l) => l.lineId);
      })();

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/complete`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({
          lines: lineIds.map((lineId) => ({ lineId, actualPriceCharged: 90 })),
          afterServicePhotoUrls: [],
        })
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('booking window (M23-S33)', () => {
    let windowCustomerId: string;
    let shortMaxServiceId: string;
    let noticeServiceId: string;
    let tenantBServiceId: string;

    beforeAll(async () => {
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-booking-window')
        .withEmail('window@booking.test')
        .withName('Window Customer')
        .withPhone('+5531944444444')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      windowCustomerId = customer.id;

      const shortMax = new ServiceEntityBuilder()
        .withTenantId(tenantAId)
        .withName('Janela Curta')
        .withDurationMinutes(30)
        .withMaxBookingAdvanceDaysOverride(5)
        .build();
      const notice = new ServiceEntityBuilder()
        .withTenantId(tenantAId)
        .withName('Aviso Prévio')
        .withDurationMinutes(30)
        .withMinBookingAdvanceHoursOverride(24 * 5)
        .build();
      const tenantBService = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withName('Servico Tenant B')
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save([shortMax, notice, tenantBService]);
      shortMaxServiceId = shortMax.id;
      noticeServiceId = notice.id;
      tenantBServiceId = tenantBService.id;
    });

    const guestBooking = (tenantId: string, body: Record<string, unknown>) =>
      request(app.getHttpServer()).post('/bookings').set(guestHeaders(tenantId)).send(body);

    it('rejects a start in the past with 422 BOOKING_SCHEDULED_IN_PAST', async () => {
      const { body } = await guestBooking(tenantAId, {
        ...validBody(),
        scheduledAt: '2020-01-06T13:00:00.000Z',
      }).expect(422);

      expect(body.code).toBe('BOOKING_SCHEDULED_IN_PAST');
    });

    it('rejects a start beyond the tenant maximum with 422 BOOKING_TOO_FAR_AHEAD', async () => {
      const { body } = await guestBooking(tenantAId, {
        ...validBody(),
        scheduledAt: `${futureDate(120)}T13:00:00.000Z`,
      }).expect(422);

      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
    });

    it("honours a service's own shorter maximum, and accepts a date inside it", async () => {
      const { body } = await guestBooking(tenantAId, {
        ...validBody(),
        serviceIds: [shortMaxServiceId],
        scheduledAt: openSlotAt(10, 15),
      }).expect(422);
      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');

      await guestBooking(tenantAId, {
        ...validBody(),
        serviceIds: [shortMaxServiceId],
        scheduledAt: openSlotAt(1, 15),
      }).expect(201);
    });

    it("honours a service's own minimum notice with 422 BOOKING_TOO_SOON, and accepts a later start", async () => {
      const { body } = await guestBooking(tenantAId, {
        ...validBody(),
        serviceIds: [noticeServiceId],
        scheduledAt: openSlotAt(2, 16),
      }).expect(422);
      expect(body.code).toBe('BOOKING_TOO_SOON');

      await guestBooking(tenantAId, {
        ...validBody(),
        serviceIds: [noticeServiceId],
        scheduledAt: openSlotAt(8, 15),
      }).expect(201);
    });

    it('applies the strictest window of a multi-service basket', async () => {
      const { body } = await guestBooking(tenantAId, {
        ...validBody(),
        serviceIds: [serviceId, shortMaxServiceId],
        scheduledAt: openSlotAt(10, 17),
      }).expect(422);

      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
    });

    it('POST /bookings/authenticated applies the same window', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, windowCustomerId, 'CUSTOMER'))
        .send({ serviceIds: [serviceId], scheduledAt: `${futureDate(120)}T13:00:00.000Z` })
        .expect(422);

      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
    });

    async function createApprovedWindowBooking(daysAhead: number): Promise<string> {
      const { body: created } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, windowCustomerId, 'CUSTOMER'))
        .send({ serviceIds: [serviceId], scheduledAt: openSlotAt(daysAhead, 11) })
        .expect(201);
      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);
      return created.bookingId as string;
    }

    it('rejects a customer reschedule to a date beyond the window with 422', async () => {
      const bookingId = await createApprovedWindowBooking(60);

      const { body } = await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-customer`)
        .set(actorHeaders(tenantAId, windowCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: `${futureDate(120)}T11:00:00.000Z` })
        .expect(422);

      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
    });

    it('lets staff reschedule beyond the window, and leaves the existing booking untouched', async () => {
      const bookingId = await createApprovedWindowBooking(61);

      const beyondWindow = openSlotAt(110, 11);
      await request(app.getHttpServer())
        .patch(`/bookings/${bookingId}/reschedule-admin`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: beyondWindow })
        .expect(200);

      const row = await ds
        .getRepository(BookingEntity)
        .findOneByOrFail({ id: bookingId, tenantId: tenantAId });
      expect(row.scheduledAt.toISOString()).toBe(beyondWindow);
    });

    it("tenant isolation: tenant A's service window never applies to tenant B's booking", async () => {
      // 10 days ahead is beyond tenant A's short-window service, but tenant B's own service has no
      // override and the tenant default allows it.
      const { body } = await guestBooking(tenantBId, {
        ...validBody(),
        serviceIds: [tenantBServiceId],
        scheduledAt: openSlotAt(10, 15),
      }).expect(201);

      expect(body.bookingId).toEqual(expect.any(String));
    });
  });

  describe('the billing bookable-until cap (M26-S18b)', () => {
    const TZ = 'America/Sao_Paulo';
    const REFUSED_EMAIL = 'cap-refused@booking.test';
    let access: InMemoryTenantAccessPort;
    let capCustomerId: string;
    let tenantBCapServiceId: string;

    // The tenant-local day of an instant: the cap is a tenant-local date, never the UTC day.
    const localDayOf = (iso: string) => utcDateToLocalDate(new Date(iso), TZ);

    const setCap = (tenantId: string, bookableUntil: string | null) =>
      access.seed(tenantId, {
        status: 'ACTIVE',
        suspensionReason: null,
        operational: true,
        features: [{ key: 'BOOKING', tier: 'STANDARD' }],
        bookableUntil,
      });

    const guestPost = (tenantId: string, body: Record<string, unknown>) =>
      request(app.getHttpServer()).post('/bookings').set(guestHeaders(tenantId)).send(body);

    const authenticatedPost = (at: string) =>
      request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantAId, capCustomerId, 'CUSTOMER'))
        .send({ scheduledAt: at, serviceIds: [serviceId] });

    async function createApprovedCapBooking(at: string): Promise<string> {
      const { body: created } = await authenticatedPost(at).expect(201);
      await request(app.getHttpServer())
        .patch(`/bookings/${created.bookingId}/approve`)
        .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
        .expect(200);
      return created.bookingId as string;
    }

    async function scheduledAtOf(bookingId: string): Promise<string> {
      const row = await ds
        .getRepository(BookingEntity)
        .findOneByOrFail({ id: bookingId, tenantId: tenantAId });
      return row.scheduledAt.toISOString();
    }

    beforeAll(async () => {
      access = app.get<InMemoryTenantAccessPort>(TENANT_ACCESS_PORT);

      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantAId)
        .withGoogleOAuthId('google-sub-booking-cap')
        .withEmail('cap@booking.test')
        .withName('Cap Customer')
        .withPhone('+5531933333333')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);
      capCustomerId = customer.id;

      const tenantBService = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withName('Servico Cap Tenant B')
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(tenantBService);
      tenantBCapServiceId = tenantBService.id;
    });

    // Suites share one app: a cap seeded here must never leak into another test.
    afterEach(() => {
      access.reactivate(tenantAId);
      access.reactivate(tenantBId);
    });

    it('refuses a guest booking on the cap day with 422 BOOKING_TOO_FAR_AHEAD and saves nothing', async () => {
      const at = openSlotAt(4, 10);
      setCap(tenantAId, localDayOf(at));

      const { body } = await guestPost(tenantAId, {
        ...validBody(),
        contactEmail: REFUSED_EMAIL,
        scheduledAt: at,
      }).expect(422);

      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
      const saved = await ds
        .getRepository(BookingEntity)
        .count({ where: { tenantId: tenantAId, contactEmail: REFUSED_EMAIL } });
      expect(saved).toBe(0);
    });

    it('accepts a guest booking whose day is before the cap day', async () => {
      const at = openSlotAt(9, 10);
      setCap(tenantAId, addDaysUTC(localDayOf(at), 2));

      const { body } = await guestPost(tenantAId, { ...validBody(), scheduledAt: at }).expect(201);

      expect(body.status).toBe('PENDING');
    });

    it('changes nothing for a tenant with a null cap', async () => {
      setCap(tenantAId, null);

      await guestPost(tenantAId, { ...validBody(), scheduledAt: openSlotAt(18, 10) }).expect(201);
    });

    it("tenant isolation: tenant B's cap never refuses tenant A's booking on that day", async () => {
      const at = openSlotAt(19, 10);
      setCap(tenantBId, localDayOf(at));

      await guestPost(tenantAId, { ...validBody(), scheduledAt: at }).expect(201);
      const { body } = await guestPost(tenantBId, {
        ...validBody(),
        serviceIds: [tenantBCapServiceId],
        scheduledAt: at,
      }).expect(422);
      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
    });

    it('POST /bookings/authenticated refuses a booking on the cap day and accepts one before it', async () => {
      const refusedAt = openSlotAt(35, 10);
      setCap(tenantAId, localDayOf(refusedAt));
      const { body } = await authenticatedPost(refusedAt).expect(422);
      expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');

      const acceptedAt = openSlotAt(36, 10);
      setCap(tenantAId, addDaysUTC(localDayOf(acceptedAt), 2));
      await authenticatedPost(acceptedAt).expect(201);
    });

    describe('PATCH /bookings/:id/reschedule-customer', () => {
      it('refuses a move past the cap, keeps the booking where it was, and accepts a move before it', async () => {
        const originalAt = openSlotAt(68, 9);
        const targetAt = openSlotAt(69, 10);
        const bookingId = await createApprovedCapBooking(originalAt);
        const reschedule = () =>
          request(app.getHttpServer())
            .patch(`/bookings/${bookingId}/reschedule-customer`)
            .set(actorHeaders(tenantAId, capCustomerId, 'CUSTOMER'))
            .send({ scheduledAt: targetAt });

        setCap(tenantAId, localDayOf(targetAt));
        const { body } = await reschedule().expect(422);
        expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
        expect(await scheduledAtOf(bookingId)).toBe(originalAt);

        setCap(tenantAId, addDaysUTC(localDayOf(targetAt), 2));
        await reschedule().expect(200);
        expect(await scheduledAtOf(bookingId)).toBe(targetAt);
      });
    });

    describe('PATCH /bookings/:id/reschedule-admin', () => {
      it('holds staff to the cap, leaving the booking unmoved, and accepts a move before it', async () => {
        const originalAt = openSlotAt(71, 9);
        const targetAt = openSlotAt(72, 10);
        const bookingId = await createApprovedCapBooking(originalAt);
        const reschedule = () =>
          request(app.getHttpServer())
            .patch(`/bookings/${bookingId}/reschedule-admin`)
            .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
            .send({ scheduledAt: targetAt });

        setCap(tenantAId, localDayOf(targetAt));
        const { body } = await reschedule().expect(422);
        expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
        expect(await scheduledAtOf(bookingId)).toBe(originalAt);

        setCap(tenantAId, addDaysUTC(localDayOf(targetAt), 2));
        await reschedule().expect(200);
        expect(await scheduledAtOf(bookingId)).toBe(targetAt);
      });
    });

    describe('PATCH /bookings/:id/approve', () => {
      const approve = (bookingId: string, body: Record<string, unknown> = {}) =>
        request(app.getHttpServer())
          .patch(`/bookings/${bookingId}/approve`)
          .set(actorHeaders(tenantAId, STAFF_ID, 'MANAGER'))
          .send(body);

      const statusOf = async (bookingId: string) =>
        (
          await ds
            .getRepository(BookingEntity)
            .findOneByOrFail({ id: bookingId, tenantId: tenantAId })
        ).status;

      it('refuses an approval at a new time past the cap and leaves the booking PENDING, then approves a new time before it', async () => {
        const { body: created } = await authenticatedPost(openSlotAt(39, 10)).expect(201);
        const newAt = openSlotAt(73, 10);

        setCap(tenantAId, localDayOf(newAt));
        const { body } = await approve(created.bookingId, { scheduledAt: newAt }).expect(422);
        expect(body.code).toBe('BOOKING_TOO_FAR_AHEAD');
        expect(await statusOf(created.bookingId)).toBe('PENDING');

        setCap(tenantAId, addDaysUTC(localDayOf(newAt), 2));
        await approve(created.bookingId, { scheduledAt: newAt }).expect(200);
        expect(await statusOf(created.bookingId)).toBe('APPROVED');
        expect(await scheduledAtOf(created.bookingId)).toBe(newAt);
      });

      it('still approves a request at its own time, even when that day is past the cap', async () => {
        const at = openSlotAt(74, 10);
        const { body: created } = await authenticatedPost(at).expect(201);

        setCap(tenantAId, localDayOf(at));
        await approve(created.bookingId).expect(200);

        expect(await statusOf(created.bookingId)).toBe('APPROVED');
      });
    });

    describe('GET /bookings/:id (the customer reschedule window)', () => {
      it('clamps reschedule.window.maxAdvanceDays to the whole days until the cap, and leaves it alone without one', async () => {
        const bookingId = await createApprovedCapBooking(openSlotAt(38, 10));
        const read = async () => {
          const { body } = await request(app.getHttpServer())
            .get(`/bookings/${bookingId}`)
            .set(actorHeaders(tenantAId, capCustomerId, 'CUSTOMER'))
            .expect(200);
          return body.reschedule.window.maxAdvanceDays as number;
        };

        expect(await read()).toBe(90);

        setCap(tenantAId, addDaysUTC(todayInTimezone(TZ), 45));
        expect(await read()).toBe(45);
      });
    });
  });
});
