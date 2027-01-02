// @tier critical

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  ResourceEntityBuilder,
  ScheduleClosureEntityBuilder,
  ScheduleOpeningEntityBuilder,
  ServiceEntityBuilder,
  ServiceLegEntityBuilder,
  ServiceLegResourceRequirementEntityBuilder,
} from '../../../../test/builders/booking/index';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { nextWeekday } from '../../../../test/utils/date-helpers';
import { PlatformModule } from '../../../platform/platform.module';
import { ResourceType } from '../../domain/resource.types';
import { ResourceEntity } from '../entities/resource.entity';
import { ScheduleClosureEntity } from '../entities/schedule-closure.entity';
import { ScheduleOpeningEntity } from '../entities/schedule-opening.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
} from '../entities/service-leg.entity';
import { ServiceEntity } from '../entities/service.entity';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';

const TEST_KEY = 'availability-integ-test-key-avail-xx'; // 36 chars

// UTC day-of-week constants (0=Sun, 1=Mon, …, 6=Sat).
const MONDAY = nextWeekday(1);
const SUNDAY = nextWeekday(0);

function tenantHeader(tenantId: string): Record<string, string> {
  return { 'x-tenant-id': tenantId, 'x-correlation-id': 'test-correlation-id' };
}

describe('ScheduleAvailabilityController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let tenantAId: string;
  let tenantBId: string;
  let serviceId: string;

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = TEST_KEY;
    ({ app, ds } = await createBookingIntegrationApp({
      extraModules: [PlatformModule],
    }));

    // Seed base tenants via the canonical API — no direct DB access to the platform context.
    const { body: a } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({
        name: 'Avail Tenant A',
        slug: 'avail-tenant-a',
        adminEmail: 'a@avail.test',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
      })
      .expect(201);
    tenantAId = a.tenantId as string;

    const { body: b } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({
        name: 'Avail Tenant B',
        slug: 'avail-tenant-b',
        adminEmail: 'b@avail.test',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
      })
      .expect(201);
    tenantBId = b.tenantId as string;

    const svc = new ServiceEntityBuilder().withTenantId(tenantAId).withDurationMinutes(30).build();
    await ds.getRepository(ServiceEntity).save(svc);
    serviceId = svc.id;
  });

  afterAll(async () => {
    delete process.env['PLATFORM_ADMIN_KEY'];
    await app.close();
  });

  // ─── Happy path ───────────────────────────────────────────────────────────────

  describe('GET /schedule/availability — happy path', () => {
    it('returns available slots for an open weekday with no closures', async () => {
      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${serviceId}`)
        .set(tenantHeader(tenantAId))
        .expect(200);

      expect(body.date).toBe(MONDAY);
      expect(body.available).toBe(true);
      expect(Array.isArray(body.slots)).toBe(true);
      expect(body.slots.length).toBeGreaterThan(0);
      expect(body.slots[0]).toMatchObject({
        startsAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/),
        endsAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/),
      });
    });

    it('does not trim a day beyond the booking window — only booking it is refused', async () => {
      // 60 weeks ahead is past the highest tenant maximum (365 days): staff and the alert sweep read
      // the same endpoint, so the read still lists the day.
      const farMonday = nextWeekday(1, 60);

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${farMonday}&serviceIds=${serviceId}`)
        .set(tenantHeader(tenantAId))
        .expect(200);

      expect(body.available).toBe(true);
      expect(body.slots.length).toBeGreaterThan(0);
    });

    it('returns empty slots for a normally-closed day (Sunday)', async () => {
      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${SUNDAY}&serviceIds=${serviceId}`)
        .set(tenantHeader(tenantAId))
        .expect(200);

      expect(body.available).toBe(false);
      expect(body.slots).toHaveLength(0);
    });
  });

  // ─── Closure scenarios ────────────────────────────────────────────────────────

  describe('GET /schedule/availability — closure scenarios', () => {
    it('returns empty slots when a full-day closure exists', async () => {
      const { body: tenantBody } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Avail Closure Tenant',
          slug: 'avail-closure',
          adminEmail: 'closure@avail.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const closureTenantId = tenantBody.tenantId as string;

      const svc = new ServiceEntityBuilder()
        .withTenantId(closureTenantId)
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);
      await ds
        .getRepository(ScheduleClosureEntity)
        .save(
          new ScheduleClosureEntityBuilder().withTenantId(closureTenantId).withDate(MONDAY).build(),
        );

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${svc.id}`)
        .set(tenantHeader(closureTenantId))
        .expect(200);

      expect(body.available).toBe(false);
      expect(body.slots).toHaveLength(0);
    });

    it('blocks only the closure window for a partial closure', async () => {
      const { body: tenantBody } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Avail Partial Tenant',
          slug: 'avail-partial',
          adminEmail: 'partial@avail.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const partialTenantId = tenantBody.tenantId as string;

      const svc = new ServiceEntityBuilder()
        .withTenantId(partialTenantId)
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);

      // Partial closure 10:00-12:00. With 30 min service + 60 min buffer = 90 min total,
      // slots whose window overlaps [10:00, 12:00) are blocked; slots from 12:00 onward are free.
      await ds
        .getRepository(ScheduleClosureEntity)
        .save(
          new ScheduleClosureEntityBuilder()
            .withTenantId(partialTenantId)
            .withDate(MONDAY)
            .withStartTime('10:00')
            .withEndTime('12:00')
            .build(),
        );

      const { body: withoutClosure } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${nextWeekday(2)}&serviceIds=${svc.id}`)
        .set(tenantHeader(partialTenantId))
        .expect(200);

      const { body: withClosure } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${svc.id}`)
        .set(tenantHeader(partialTenantId))
        .expect(200);

      // Partial closure reduces — but does not eliminate — available slots.
      expect(withClosure.available).toBe(true);
      expect(withClosure.slots.length).toBeGreaterThan(0);
      expect(withClosure.slots.length).toBeLessThan(withoutClosure.slots.length);
    });

    it('respects multiple partial closures on the same day', async () => {
      const { body: tenantBody } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Avail Multi Tenant',
          slug: 'avail-multi',
          adminEmail: 'multi@avail.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const multiTenantId = tenantBody.tenantId as string;

      const svc = new ServiceEntityBuilder()
        .withTenantId(multiTenantId)
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);

      const closureDate = nextWeekday(2); // Tuesday
      await ds
        .getRepository(ScheduleClosureEntity)
        .save(
          new ScheduleClosureEntityBuilder()
            .withTenantId(multiTenantId)
            .withDate(closureDate)
            .withStartTime('09:00')
            .withEndTime('12:00')
            .build(),
        );
      await ds
        .getRepository(ScheduleClosureEntity)
        .save(
          new ScheduleClosureEntityBuilder()
            .withTenantId(multiTenantId)
            .withDate(closureDate)
            .withStartTime('14:00')
            .withEndTime('16:00')
            .build(),
        );

      const { body: noClosures } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${svc.id}`)
        .set(tenantHeader(multiTenantId))
        .expect(200);

      const { body: twoClosures } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${closureDate}&serviceIds=${svc.id}`)
        .set(tenantHeader(multiTenantId))
        .expect(200);

      expect(twoClosures.available).toBe(true);
      expect(twoClosures.slots.length).toBeLessThan(noClosures.slots.length);
    });
  });

  // ─── Opening scenarios ────────────────────────────────────────────────────────

  describe('GET /schedule/availability — opening scenarios', () => {
    it('returns slots for a normally-closed day that has a ScheduleOpening', async () => {
      const { body: tenantBody } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Avail Opening Tenant',
          slug: 'avail-opening',
          adminEmail: 'opening@avail.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const openingTenantId = tenantBody.tenantId as string;

      const svc = new ServiceEntityBuilder()
        .withTenantId(openingTenantId)
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);
      await ds
        .getRepository(ScheduleOpeningEntity)
        .save(
          new ScheduleOpeningEntityBuilder()
            .withTenantId(openingTenantId)
            .withDate(SUNDAY)
            .withStartTime('09:00')
            .withEndTime('14:00')
            .build(),
        );

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${SUNDAY}&serviceIds=${svc.id}`)
        .set(tenantHeader(openingTenantId))
        .expect(200);

      expect(body.available).toBe(true);
      expect(body.slots.length).toBeGreaterThan(0);
    });

    it('opening overrides a full-day closure on the same date', async () => {
      const { body: tenantBody } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Avail Override Tenant',
          slug: 'avail-override',
          adminEmail: 'override@avail.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const overrideTenantId = tenantBody.tenantId as string;

      const svc = new ServiceEntityBuilder()
        .withTenantId(overrideTenantId)
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);

      const openDate = nextWeekday(3); // Wednesday
      await ds
        .getRepository(ScheduleClosureEntity)
        .save(
          new ScheduleClosureEntityBuilder()
            .withTenantId(overrideTenantId)
            .withDate(openDate)
            .build(),
        );
      await ds
        .getRepository(ScheduleOpeningEntity)
        .save(
          new ScheduleOpeningEntityBuilder()
            .withTenantId(overrideTenantId)
            .withDate(openDate)
            .withStartTime('10:00')
            .withEndTime('15:00')
            .build(),
        );

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${openDate}&serviceIds=${svc.id}`)
        .set(tenantHeader(overrideTenantId))
        .expect(200);

      // Opening wins — slots are available despite the full-day closure.
      expect(body.available).toBe(true);
      expect(body.slots.length).toBeGreaterThan(0);
    });
  });

  // ─── appointmentEndsAt (TD51-S01) ─────────────────────────────────────────────

  describe('GET /schedule/availability — appointmentEndsAt', () => {
    const MIN = 60_000;
    // TenantSettings.default().booking.serviceBufferMinutes — what a service inheriting (null) gets.
    const TENANT_DEFAULT_BUFFER = 60;
    let apptTenantId: string;

    const firstSlotGaps = async (
      serviceIds: string,
      tenantId = apptTenantId,
    ): Promise<{ appointment: number; buffer: number }> => {
      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${serviceIds}`)
        .set(tenantHeader(tenantId))
        .expect(200);
      const slot = body.slots[0] as { startsAt: string; appointmentEndsAt: string; endsAt: string };
      return {
        appointment: (Date.parse(slot.appointmentEndsAt) - Date.parse(slot.startsAt)) / MIN,
        buffer: (Date.parse(slot.endsAt) - Date.parse(slot.appointmentEndsAt)) / MIN,
      };
    };

    beforeAll(async () => {
      const { body } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: 'Avail Appt Tenant',
          slug: 'avail-appt-tenant',
          adminEmail: 'appt@avail.test',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      apptTenantId = body.tenantId as string;
    });

    it('a flat service with a 10-minute buffer: endsAt is the appointment end plus the buffer', async () => {
      const svc = new ServiceEntityBuilder()
        .withTenantId(apptTenantId)
        .withDurationMinutes(50)
        .withBufferAfterMinutes(10)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);

      expect(await firstSlotGaps(svc.id)).toEqual({ appointment: 50, buffer: 10 });
    });

    it('a flat service inheriting the tenant buffer (null) is reserved for the tenant default beyond its appointment end', async () => {
      const svc = new ServiceEntityBuilder()
        .withTenantId(apptTenantId)
        .withDurationMinutes(50)
        .withBufferAfterMinutes(null)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);

      expect(await firstSlotGaps(svc.id)).toEqual({
        appointment: 50,
        buffer: TENANT_DEFAULT_BUFFER,
      });
    });

    it('an explicit 0 buffer makes appointmentEndsAt equal endsAt', async () => {
      const svc = new ServiceEntityBuilder()
        .withTenantId(apptTenantId)
        .withDurationMinutes(50)
        .withBufferAfterMinutes(0)
        .build();
      await ds.getRepository(ServiceEntity).save(svc);

      expect(await firstSlotGaps(svc.id)).toEqual({ appointment: 50, buffer: 0 });
    });

    it('a legged service: the appointment spans its legs and the transition gap, then the buffer follows', async () => {
      const room = new ResourceEntityBuilder()
        .withTenantId(apptTenantId)
        .withType(ResourceType.ROOM)
        .build();
      await ds.getRepository(ResourceEntity).save(room);
      // durationMinutes is the persisted total span: 20 + 15 transition gap + 25.
      const legged = new ServiceEntityBuilder()
        .withTenantId(apptTenantId)
        .withDurationMinutes(60)
        .withBufferAfterMinutes(10)
        .build();
      await ds.getRepository(ServiceEntity).save(legged);
      const legSpecs = [
        { legIndex: 0, durationMinutes: 20, transitionGapAfterMinutes: 15 },
        { legIndex: 1, durationMinutes: 25, transitionGapAfterMinutes: 0 },
      ];
      for (const spec of legSpecs) {
        const leg = new ServiceLegEntityBuilder()
          .withTenantId(apptTenantId)
          .withServiceId(legged.id)
          .withLegIndex(spec.legIndex)
          .withName(`Etapa ${spec.legIndex + 1}`)
          .withDurationMinutes(spec.durationMinutes)
          .withTransitionGapAfterMinutes(spec.transitionGapAfterMinutes)
          .build();
        await ds.getRepository(ServiceLegEntity).save(leg);
        await ds
          .getRepository(ServiceLegResourceRequirementEntity)
          .save(
            new ServiceLegResourceRequirementEntityBuilder()
              .withTenantId(apptTenantId)
              .withLegId(leg.id)
              .withResourceType(ResourceType.ROOM)
              .withSelectionMode('AUTO_ANY')
              .build(),
          );
      }

      expect(await firstSlotGaps(legged.id)).toEqual({ appointment: 60, buffer: 10 });
    });
  });

  // ─── Validation errors ────────────────────────────────────────────────────────

  describe('GET /schedule/availability — validation errors', () => {
    it('returns 422 for a past date', async () => {
      const twoDaysAgo = new Date();
      twoDaysAgo.setUTCDate(twoDaysAgo.getUTCDate() - 2);
      const past = twoDaysAgo.toISOString().slice(0, 10);

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${past}&serviceIds=${serviceId}`)
        .set(tenantHeader(tenantAId))
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('returns 404 for a service that does not belong to the tenant', async () => {
      const tenantBSvc = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(tenantBSvc);

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${tenantBSvc.id}`)
        .set(tenantHeader(tenantAId))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 400 for a deactivated service', async () => {
      const inactiveSvc = new ServiceEntityBuilder()
        .withTenantId(tenantAId)
        .withIsActive(false)
        .withDurationMinutes(30)
        .build();
      await ds.getRepository(ServiceEntity).save(inactiveSvc);

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${inactiveSvc.id}`)
        .set(tenantHeader(tenantAId))
        .expect(400);

      expect(body.status).toBe(400);
    });

    it('returns 400 when X-Tenant-ID header is missing', async () => {
      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${serviceId}`)
        .expect(400);

      expect(body.status).toBe(400);
    });
  });

  // ─── Tenant isolation ─────────────────────────────────────────────────────────

  describe('GET /schedule/availability — tenant isolation', () => {
    it("Tenant B's full-day closure does not affect Tenant A's availability", async () => {
      await ds
        .getRepository(ScheduleClosureEntity)
        .save(new ScheduleClosureEntityBuilder().withTenantId(tenantBId).withDate(MONDAY).build());

      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${serviceId}`)
        .set(tenantHeader(tenantAId))
        .expect(200);

      expect(body.available).toBe(true);
      expect(body.slots.length).toBeGreaterThan(0);
    });

    it("resolves both timestamps from the caller's own service only, never from another tenant's service of the same id", async () => {
      const tenantBSvc = new ServiceEntityBuilder()
        .withTenantId(tenantBId)
        .withDurationMinutes(45)
        .withBufferAfterMinutes(15)
        .build();
      await ds.getRepository(ServiceEntity).save(tenantBSvc);

      // Tenant A asking for tenant B's service id: 404, no slots (and so no timestamps) leak.
      const { body: leaked } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${MONDAY}&serviceIds=${tenantBSvc.id}`)
        .set(tenantHeader(tenantAId))
        .expect(404);
      expect(leaked.slots).toBeUndefined();

      // Tenant B itself gets its own service's appointment end and buffer.
      // Tuesday: the test above closes tenant B's Monday.
      const { body } = await request(app.getHttpServer())
        .get(`/schedule/availability?date=${nextWeekday(2)}&serviceIds=${tenantBSvc.id}`)
        .set(tenantHeader(tenantBId))
        .expect(200);
      const [slot] = body.slots as {
        startsAt: string;
        appointmentEndsAt: string;
        endsAt: string;
      }[];
      expect(Date.parse(slot.appointmentEndsAt) - Date.parse(slot.startsAt)).toBe(45 * 60_000);
      expect(Date.parse(slot.endsAt) - Date.parse(slot.appointmentEndsAt)).toBe(15 * 60_000);
    });
  });
});
