// @tier standard

import { ScheduleClosureEntityBuilder } from '../../../../test/builders/booking/index';
import { DEFAULT_TEST_BUSINESS_HOURS } from '../../../../test/utils/business-hours-fixtures';
import { addDaysUTC, utcDateToLocalDate } from '../../../../shared/utils/calendar-date';
import { TENANT_ACCESS_PORT } from '../../../../shared/ports/tenant-access.port';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { ScheduleClosureEntity } from '../entities/schedule-closure.entity';
import { openSlotAt } from '../../../../test/utils/date-helpers';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { TenantEntityBuilder } from '../../../../test/builders/platform/tenant-entity.builder';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import {
  cleanupFutureCommitmentTenant,
  occupiedResourceIds,
  seedFutureBooking,
  seedResource,
  seedService,
} from '../../../../test/utils/future-commitment-db-fixture';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { BookingEntity } from '../entities/booking.entity';
import { BookingStatusTransitionEntity } from '../entities/booking-status-transition.entity';
import { FutureCommitmentExceptionEntity } from '../entities/future-commitment-exception.entity';
import { ResourceEntity } from '../entities/resource.entity';

const TENANT_A = '10000000-0000-4000-8000-000000000710';
const TENANT_B = '10000000-0000-4000-8000-000000000711';
const MANAGER_ID = '20000000-0000-4000-8000-000000000710';

describe('SchedulingExceptionController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  let access: InMemoryTenantAccessPort;

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createBookingIntegrationApp());
    access = app.get<InMemoryTenantAccessPort>(TENANT_ACCESS_PORT);
    // The booking repository reads the tenant's currency from the real tenant row.
    await ds
      .getRepository(TenantEntity)
      .save([
        new TenantEntityBuilder().withId(TENANT_A).withSlug(`fce-tenant-a-${TENANT_A}`).build(),
        new TenantEntityBuilder().withId(TENANT_B).withSlug(`fce-tenant-b-${TENANT_B}`).build(),
      ]);
  });

  beforeEach(() => {
    eventBus.published.length = 0;
  });

  afterEach(async () => {
    // A cap seeded by a test must never leak into another one.
    access.reactivate(TENANT_A);
    access.reactivate(TENANT_B);
    await cleanupFutureCommitmentTenant(ds, [TENANT_A, TENANT_B]);
  });

  afterAll(async () => {
    await ds.getRepository(TenantEntity).delete({ id: TENANT_A });
    await ds.getRepository(TenantEntity).delete({ id: TENANT_B });
    await app.close();
  });

  const as = (tenantId = TENANT_A, role: 'MANAGER' | 'STAFF' = 'MANAGER') =>
    actorHeaders(tenantId, MANAGER_ID, role);

  const setCap = (tenantId: string, bookableUntil: string | null) =>
    access.seed(tenantId, {
      status: 'ACTIVE',
      suspensionReason: null,
      operational: true,
      features: [{ key: 'BOOKING', tier: 'STANDARD' }],
      bookableUntil,
    });

  async function deactivate(resourceId: string, tenantId = TENANT_A): Promise<void> {
    await request(app.getHttpServer())
      .delete(`/resources/${resourceId}`)
      .set(as(tenantId))
      .expect(204);
  }

  async function openEntries(tenantId = TENANT_A) {
    const { body } = await request(app.getHttpServer())
      .get('/scheduling-exceptions?status=OPEN')
      .set(as(tenantId))
      .expect(200);
    return body.items as {
      id: string;
      affectedId: string;
      sourceId: string;
      alternatives: { resourceId: string; resourceName: string }[];
      booking: {
        contactName: string;
        resourceName: string | null;
        serviceNames: string[];
        isCustomer: boolean;
        totalPrice: { amount: number; currency: string };
      } | null;
    }[];
  }

  async function openCount(tenantId = TENANT_A): Promise<number> {
    const { body } = await request(app.getHttpServer())
      .get('/scheduling-exceptions/count')
      .set(as(tenantId))
      .expect(200);
    return (body as { count: number }).count;
  }

  const resolve = (body: Record<string, unknown>, tenantId = TENANT_A) =>
    request(app.getHttpServer())
      .post('/scheduling-exceptions/resolve')
      .set(as(tenantId))
      .send(body);

  describe('raising through a real resource deactivation (UC-047 → UC-073)', () => {
    it('creates one OPEN entry per future booking, with booking summary and free alternatives', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const free = await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const first = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
        contactName: 'Ana Souza',
      });
      const second = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 72,
        status: 'PENDING',
        lockState: 'HOLD',
        contactName: 'Bruno Alves',
      });
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: -48,
      });

      await deactivate(source.id);

      const entries = await openEntries();
      expect(entries.map((e) => e.affectedId)).toEqual([first.bookingId, second.bookingId]);
      expect(entries[0].booking).toMatchObject({
        contactName: 'Ana Souza',
        resourceName: 'Sala 1',
        serviceNames: ['Sessão'],
        // A guest booking at the seed's default price: the queue card's Visitante pill and price.
        isCustomer: false,
        totalPrice: { amount: 100, currency: expect.any(String) },
      });
      expect(entries[0].alternatives).toEqual([{ resourceId: free.id, resourceName: 'Sala 2' }]);
    });

    it('publishes one ResourceDeactivationImpactRaised for the whole deactivation, not one per booking', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const service = await seedService(ds, TENANT_A);
      for (const startsInHours of [24, 48, 72]) {
        await seedFutureBooking(ds, {
          tenantId: TENANT_A,
          serviceId: service.id,
          resource: source,
          startsInHours,
        });
      }

      await deactivate(source.id);

      const impacts = eventBus.published.filter(
        (e) => e.eventName === 'ResourceDeactivationImpactRaised',
      );
      expect(impacts).toHaveLength(1);
      expect(impacts[0].tenantId).toBe(TENANT_A);
      expect(impacts[0].data).toEqual({
        resourceId: source.id,
        resourceName: 'Sala 1',
        affectedCount: 3,
      });
      expect(
        eventBus.published.filter((e) => e.eventName === 'FutureCommitmentExceptionRaised'),
      ).toHaveLength(3);
    });

    it('publishes no impact summary for a resource with no future bookings', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');

      await deactivate(source.id);

      expect(
        eventBus.published.filter((e) => e.eventName === 'ResourceDeactivationImpactRaised'),
      ).toHaveLength(0);
    });

    it('raises nothing for a resource with no future bookings', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');

      await deactivate(source.id);

      expect(await openEntries()).toEqual([]);
    });
  });

  describe('GET /scheduling-exceptions/count', () => {
    it('matches the open list and drops as entries are closed', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      for (const startsInHours of [24, 48, 72]) {
        await seedFutureBooking(ds, {
          tenantId: TENANT_A,
          serviceId: service.id,
          resource: source,
          startsInHours,
        });
      }
      await deactivate(source.id);
      const entries = await openEntries();

      expect(await openCount()).toBe(entries.length);
      expect(await openCount()).toBe(3);

      await resolve({ exceptionIds: [entries[0].id], resolutionType: 'CANCEL' }).expect(200);

      expect(await openCount()).toBe(2);
    });
  });

  describe('bulk REASSIGN', () => {
    it('keeps each booking’s time, changes its resource, and leaves the conflicting one OPEN', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const target = await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const bookings = [
        await seedFutureBooking(ds, {
          tenantId: TENANT_A,
          serviceId: service.id,
          resource: source,
          startsInHours: 24,
        }),
        await seedFutureBooking(ds, {
          tenantId: TENANT_A,
          serviceId: service.id,
          resource: source,
          startsInHours: 48,
        }),
        await seedFutureBooking(ds, {
          tenantId: TENANT_A,
          serviceId: service.id,
          resource: source,
          startsInHours: 72,
        }),
      ];
      // Sala 2 is busy exactly when the middle booking happens.
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: target,
        startsInHours: 48,
      });
      await deactivate(source.id);
      const entries = await openEntries();

      const { body } = await resolve({
        exceptionIds: entries.map((e) => e.id),
        resolutionType: 'REASSIGN',
        target: { resourceId: target.id },
      }).expect(200);

      const byBooking = new Map(entries.map((e) => [e.affectedId, e.id]));
      const outcome = (bookingId: string) =>
        body.results.find(
          (r: { exceptionId: string }) => r.exceptionId === byBooking.get(bookingId),
        );
      expect(outcome(bookings[0].bookingId).outcome).toBe('RESOLVED');
      expect(outcome(bookings[2].bookingId).outcome).toBe('RESOLVED');
      expect(outcome(bookings[1].bookingId)).toMatchObject({
        outcome: 'STILL_OPEN',
        errorCode: 'BOOKING_EXCEPTION_REASSIGN_TARGET_INVALID',
      });

      expect(await occupiedResourceIds(ds, TENANT_A, bookings[0].bookingId)).toEqual([target.id]);
      expect(await occupiedResourceIds(ds, TENANT_A, bookings[1].bookingId)).toEqual([source.id]);
      expect(await occupiedResourceIds(ds, TENANT_A, bookings[2].bookingId)).toEqual([target.id]);
      // Times untouched.
      for (const seeded of [bookings[0], bookings[2]]) {
        const stored = await ds
          .getRepository(BookingEntity)
          .findOneByOrFail({ id: seeded.bookingId });
        expect(stored.scheduledAt.getTime()).toBe(seeded.startsAt.getTime());
        expect(stored.status).toBe('APPROVED');
      }
      const stillOpen = await openEntries();
      expect(stillOpen.map((e) => e.affectedId)).toEqual([bookings[1].bookingId]);
    });

    it('publishes BookingResourceReassigned for each moved booking only, under the booking’s tenant', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const target = await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const bookings = [];
      for (const startsInHours of [24, 48, 72]) {
        bookings.push(
          await seedFutureBooking(ds, {
            tenantId: TENANT_A,
            serviceId: service.id,
            resource: source,
            startsInHours,
          }),
        );
      }
      // Sala 2 is busy exactly when the middle booking happens, so that one stays OPEN.
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: target,
        startsInHours: 48,
      });
      await deactivate(source.id);
      const entries = await openEntries();
      eventBus.published.length = 0;

      await resolve({
        exceptionIds: entries.map((e) => e.id),
        resolutionType: 'REASSIGN',
        target: { resourceId: target.id },
        reason: 'internal note about the closure',
      }).expect(200);

      const reassigned = eventBus.published.filter(
        (e) => e.eventName === 'BookingResourceReassigned',
      );
      expect(reassigned.map((e) => e.data['bookingId']).sort()).toEqual(
        [bookings[0].bookingId, bookings[2].bookingId].sort(),
      );
      for (const event of reassigned) {
        expect(event.tenantId).toBe(TENANT_A);
        expect(event.data['newResourceName']).toBe('Sala 2');
        expect(event.data['reassignedBy']).toBe(MANAGER_ID);
        expect(JSON.stringify(event.data)).not.toContain('internal note');
      }
      expect(eventBus.published.some((e) => e.eventName === 'BookingRescheduled')).toBe(false);
    });

    it('with AUTO gives each booking a free resource of the same type', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'REASSIGN',
        target: { mode: 'AUTO' },
      }).expect(200);

      expect(body.results).toEqual([{ exceptionId: entry.id, outcome: 'RESOLVED' }]);
      expect(await occupiedResourceIds(ds, TENANT_A, seeded.bookingId)).not.toEqual([source.id]);
    });
  });

  describe('CANCEL and RESCHEDULE', () => {
    it('CANCEL cancels the booking and releases its real occupancy row', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'CANCEL',
        reason: 'room closed',
      }).expect(200);

      expect(body.results[0].outcome).toBe('RESOLVED');
      const stored = await ds
        .getRepository(BookingEntity)
        .findOneByOrFail({ id: seeded.bookingId });
      expect(stored.status).toBe('CANCELLED');
      expect(await occupiedResourceIds(ds, TENANT_A, seeded.bookingId)).toEqual([]);
      expect(
        await ds
          .getRepository(BookingStatusTransitionEntity)
          .find({ where: { tenantId: TENANT_A, bookingId: seeded.bookingId } }),
      ).toMatchObject([
        {
          fromStatus: 'APPROVED',
          toStatus: 'CANCELLED',
          actorType: 'MANAGER',
          actorId: MANAGER_ID,
          reason: 'room closed',
        },
      ]);
      const closed = await ds
        .getRepository(FutureCommitmentExceptionEntity)
        .findOneByOrFail({ id: entry.id });
      expect(closed).toMatchObject({ status: 'RESOLVED', resolutionType: 'CANCEL' });
    });

    it('RESCHEDULE moves an APPROVED booking to the new time and its occupancy row with it', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const replacement = await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();
      const newTime = openSlotAt(8, 11);

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      }).expect(200);

      expect(body.results).toEqual([{ exceptionId: entry.id, outcome: 'RESOLVED' }]);
      const stored = await ds
        .getRepository(BookingEntity)
        .findOneByOrFail({ id: seeded.bookingId });
      expect(stored.scheduledAt.toISOString()).toBe(newTime);
      expect(await occupiedResourceIds(ds, TENANT_A, seeded.bookingId)).toEqual([replacement.id]);
    });

    it('RESCHEDULE to a closed day keeps the entry OPEN with BOOKING_SLOT_CLOSED and leaves the booking where it was (TD50)', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();
      // Its own day, far from the ones the other cases use: the database is shared by the whole file.
      const newTime = openSlotAt(60, 11);
      await ds.getRepository(ScheduleClosureEntity).save(
        new ScheduleClosureEntityBuilder()
          .withTenantId(TENANT_A)
          .withDate(utcDateToLocalDate(new Date(newTime), DEFAULT_TEST_BUSINESS_HOURS.timezone))
          .build(),
      );

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      }).expect(200);

      expect(body.results[0]).toMatchObject({
        outcome: 'STILL_OPEN',
        errorCode: 'BOOKING_SLOT_CLOSED',
      });
      const row = await ds.getRepository(BookingEntity).findOneByOrFail({ id: seeded.bookingId });
      expect(row.scheduledAt.getTime()).toBe(seeded.startsAt.getTime());
      expect((await openEntries()).map((e) => e.id)).toEqual([entry.id]);
    });

    it("RESCHEDULE: another tenant's closure on the new day does not refuse it (TD50)", async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();
      const newTime = openSlotAt(8, 11);
      await ds.getRepository(ScheduleClosureEntity).save(
        new ScheduleClosureEntityBuilder()
          .withTenantId(TENANT_B)
          .withDate(utcDateToLocalDate(new Date(newTime), DEFAULT_TEST_BUSINESS_HOURS.timezone))
          .build(),
      );

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      }).expect(200);

      expect(body.results).toEqual([{ exceptionId: entry.id, outcome: 'RESOLVED' }]);
    });

    it('RESCHEDULE is not held to the booking window — a manager may move a booking past the tenant maximum', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const replacement = await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();
      // 400 days ahead is past the highest tenant maximum (365 days), where a customer's own
      // reschedule is refused; the worklist is staff-side and exempt.
      const newTime = openSlotAt(350, 11);

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      }).expect(200);

      expect(body.results).toEqual([{ exceptionId: entry.id, outcome: 'RESOLVED' }]);
      const stored = await ds
        .getRepository(BookingEntity)
        .findOneByOrFail({ id: seeded.bookingId });
      expect(stored.scheduledAt.toISOString()).toBe(newTime);
      expect(await occupiedResourceIds(ds, TENANT_A, seeded.bookingId)).toEqual([replacement.id]);
    });

    // M26-S18b: unlike the booking window, the billing bookable-until cap has no staff exemption.
    it('RESCHEDULE past the bookable-until cap keeps the entry OPEN with BOOKING_TOO_FAR_AHEAD and leaves the booking where it was', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();
      const newTime = openSlotAt(8, 11);
      setCap(TENANT_A, utcDateToLocalDate(new Date(newTime), DEFAULT_TEST_BUSINESS_HOURS.timezone));

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      }).expect(200);

      expect(body.results[0]).toMatchObject({
        exceptionId: entry.id,
        outcome: 'STILL_OPEN',
        errorCode: 'BOOKING_TOO_FAR_AHEAD',
      });
      const row = await ds.getRepository(BookingEntity).findOneByOrFail({ id: seeded.bookingId });
      expect(row.scheduledAt.getTime()).toBe(seeded.startsAt.getTime());
      expect((await openEntries()).map((e) => e.id)).toEqual([entry.id]);
    });

    it('RESCHEDULE to a time before the bookable-until cap resolves the entry', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const replacement = await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();
      const newTime = openSlotAt(8, 11);
      const newDay = utcDateToLocalDate(new Date(newTime), DEFAULT_TEST_BUSINESS_HOURS.timezone);
      setCap(TENANT_A, addDaysUTC(newDay, 2));

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      }).expect(200);

      expect(body.results).toEqual([{ exceptionId: entry.id, outcome: 'RESOLVED' }]);
      const stored = await ds
        .getRepository(BookingEntity)
        .findOneByOrFail({ id: seeded.bookingId });
      expect(stored.scheduledAt.toISOString()).toBe(newTime);
      expect(await occupiedResourceIds(ds, TENANT_A, seeded.bookingId)).toEqual([replacement.id]);
    });

    it("RESCHEDULE: another tenant's bookable-until cap does not refuse it", async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();
      const newTime = openSlotAt(8, 11);
      setCap(TENANT_B, utcDateToLocalDate(new Date(newTime), DEFAULT_TEST_BUSINESS_HOURS.timezone));

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: newTime,
      }).expect(200);

      expect(body.results).toEqual([{ exceptionId: entry.id, outcome: 'RESOLVED' }]);
    });

    it('RESCHEDULE refuses a PENDING booking and keeps the entry OPEN', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
        status: 'PENDING',
        lockState: 'HOLD',
      });
      await deactivate(source.id);
      const [entry] = await openEntries();

      const { body } = await resolve({
        exceptionIds: [entry.id],
        resolutionType: 'RESCHEDULE',
        scheduledAt: openSlotAt(8, 11),
      }).expect(200);

      expect(body.results[0]).toMatchObject({
        outcome: 'STILL_OPEN',
        errorCode: 'BOOKING_INVALID_TRANSITION',
      });
      expect((await openEntries()).map((e) => e.id)).toEqual([entry.id]);
    });
  });

  describe('dismiss and KEEP', () => {
    it('dismisses entries with a reason and removes them from the open list', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const service = await seedService(ds, TENANT_A);
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();

      const { body } = await request(app.getHttpServer())
        .post('/scheduling-exceptions/dismiss')
        .set(as())
        .send({ exceptionIds: [entry.id], reason: 'handled by phone' })
        .expect(200);

      expect(body.results).toEqual([{ exceptionId: entry.id, outcome: 'RESOLVED' }]);
      expect(await openEntries()).toEqual([]);
      const stored = await ds
        .getRepository(FutureCommitmentExceptionEntity)
        .findOneByOrFail({ id: entry.id });
      expect(stored).toMatchObject({ status: 'DISMISSED', resolutionReason: 'handled by phone' });
    });

    it('KEEP resolves without touching the booking or its occupancy', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const service = await seedService(ds, TENANT_A);
      const seeded = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();

      await resolve({ exceptionIds: [entry.id], resolutionType: 'KEEP' }).expect(200);

      expect(await occupiedResourceIds(ds, TENANT_A, seeded.bookingId)).toEqual([source.id]);
    });
  });

  describe('concurrency', () => {
    it('two managers resolving the same entry at once: exactly one wins, the other is told it is closed', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const service = await seedService(ds, TENANT_A);
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();

      const [first, second] = await Promise.all([
        resolve({ exceptionIds: [entry.id], resolutionType: 'KEEP' }),
        resolve({ exceptionIds: [entry.id], resolutionType: 'KEEP' }),
      ]);

      const outcomes = [first.body.results[0], second.body.results[0]];
      expect(outcomes.filter((r) => r.outcome === 'RESOLVED')).toHaveLength(1);
      expect(outcomes.find((r) => r.outcome === 'STILL_OPEN')).toMatchObject({
        errorCode: 'BOOKING_EXCEPTION_ALREADY_RESOLVED',
      });
    });
  });

  describe('GET /scheduling-exceptions/by-booking/:bookingId and the hasOpenException marker (M23-S46)', () => {
    async function markedAndPlain() {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const untouched = await seedResource(ds, TENANT_A, 'Sala 2');
      const service = await seedService(ds, TENANT_A);
      const marked = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      const plain = await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: untouched,
        startsInHours: 48,
      });
      return { source, marked, plain };
    }

    const listBookings = (tenantId = TENANT_A) =>
      request(app.getHttpServer()).get('/bookings').set(as(tenantId)).expect(200);

    const getBooking = (id: string, tenantId = TENANT_A) =>
      request(app.getHttpServer()).get(`/bookings/${id}`).set(as(tenantId)).expect(200);

    it('returns the booking’s open entries with alternatives, and an empty list for an unmarked one', async () => {
      const { source, marked, plain } = await markedAndPlain();
      await deactivate(source.id);

      const forMarked = await request(app.getHttpServer())
        .get(`/scheduling-exceptions/by-booking/${marked.bookingId}`)
        .set(as())
        .expect(200);
      const forPlain = await request(app.getHttpServer())
        .get(`/scheduling-exceptions/by-booking/${plain.bookingId}`)
        .set(as())
        .expect(200);

      expect(forMarked.body.items).toHaveLength(1);
      expect(forMarked.body.items[0]).toMatchObject({
        affectedId: marked.bookingId,
        sourceId: source.id,
        status: 'OPEN',
      });
      expect(forMarked.body.items[0].alternatives.length).toBeGreaterThan(0);
      expect(forPlain.body.items).toEqual([]);
    });

    it('refuses STAFF and a malformed id, and never returns another tenant’s entries', async () => {
      const { source, marked } = await markedAndPlain();
      await deactivate(source.id);

      await request(app.getHttpServer())
        .get(`/scheduling-exceptions/by-booking/${marked.bookingId}`)
        .set(as(TENANT_A, 'STAFF'))
        .expect(403);
      await request(app.getHttpServer())
        .get('/scheduling-exceptions/by-booking/not-a-uuid')
        .set(as())
        .expect(400);
      const otherTenant = await request(app.getHttpServer())
        .get(`/scheduling-exceptions/by-booking/${marked.bookingId}`)
        .set(as(TENANT_B))
        .expect(200);
      expect(otherTenant.body.items).toEqual([]);
    });

    it('marks the booking on GET /bookings and GET /bookings/:id for staff while the entry is open, and clears it once resolved', async () => {
      const { source, marked, plain } = await markedAndPlain();
      await deactivate(source.id);

      const list = await listBookings();
      const flag = (id: string) =>
        (list.body.items as { id: string; hasOpenException: boolean }[]).find((b) => b.id === id)
          ?.hasOpenException;
      expect(flag(marked.bookingId)).toBe(true);
      expect(flag(plain.bookingId)).toBe(false);
      expect((await getBooking(marked.bookingId)).body.hasOpenException).toBe(true);
      expect((await getBooking(plain.bookingId)).body.hasOpenException).toBe(false);

      const [entry] = await openEntries();
      await resolve({ exceptionIds: [entry.id], resolutionType: 'CANCEL' }).expect(200);

      expect((await getBooking(marked.bookingId)).body.hasOpenException).toBe(false);
      const after = await listBookings();
      expect(
        (after.body.items as { id: string; hasOpenException: boolean }[]).find(
          (b) => b.id === marked.bookingId,
        )?.hasOpenException,
      ).toBe(false);
    });

    it('never marks tenant A’s booking for tenant B’s caller', async () => {
      const { source, marked } = await markedAndPlain();
      await deactivate(source.id);

      await request(app.getHttpServer())
        .get(`/bookings/${marked.bookingId}`)
        .set(as(TENANT_B))
        .expect(404);
      const other = await listBookings(TENANT_B);
      expect(other.body.items).toEqual([]);
    });
  });

  describe('access and validation', () => {
    it('returns 403 for STAFF on every route', async () => {
      const list = await request(app.getHttpServer())
        .get('/scheduling-exceptions')
        .set(as(TENANT_A, 'STAFF'));
      const resolved = await request(app.getHttpServer())
        .post('/scheduling-exceptions/resolve')
        .set(as(TENANT_A, 'STAFF'))
        .send({ exceptionIds: [MANAGER_ID], resolutionType: 'KEEP' });
      const dismissed = await request(app.getHttpServer())
        .post('/scheduling-exceptions/dismiss')
        .set(as(TENANT_A, 'STAFF'))
        .send({ exceptionIds: [MANAGER_ID], reason: 'x' });
      const counted = await request(app.getHttpServer())
        .get('/scheduling-exceptions/count')
        .set(as(TENANT_A, 'STAFF'));

      expect([list.status, resolved.status, dismissed.status, counted.status]).toEqual([
        403, 403, 403, 403,
      ]);
    });

    it('returns 400 when REASSIGN has no target', async () => {
      const res = await resolve({ exceptionIds: [MANAGER_ID], resolutionType: 'REASSIGN' });

      expect(res.status).toBe(400);
    });

    it('never exposes the retired per-id routes', async () => {
      const res = await request(app.getHttpServer())
        .post(`/scheduling-exceptions/${MANAGER_ID}/resolve`)
        .set(as())
        .send({ resolutionType: 'KEEP' });

      expect(res.status).toBe(404);
    });
  });

  describe('tenant isolation', () => {
    it('never lists, resolves or dismisses another tenant’s entry', async () => {
      const source = await seedResource(ds, TENANT_A, 'Sala 1');
      const service = await seedService(ds, TENANT_A);
      await seedFutureBooking(ds, {
        tenantId: TENANT_A,
        serviceId: service.id,
        resource: source,
        startsInHours: 24,
      });
      await deactivate(source.id);
      const [entry] = await openEntries();

      expect(await openEntries(TENANT_B)).toEqual([]);
      expect(await openCount(TENANT_B)).toBe(0);
      const resolved = await resolve(
        { exceptionIds: [entry.id], resolutionType: 'CANCEL' },
        TENANT_B,
      ).expect(200);
      expect(resolved.body.results[0]).toMatchObject({
        outcome: 'STILL_OPEN',
        errorCode: 'BOOKING_EXCEPTION_NOT_FOUND',
      });
      const dismissed = await request(app.getHttpServer())
        .post('/scheduling-exceptions/dismiss')
        .set(as(TENANT_B))
        .send({ exceptionIds: [entry.id], reason: 'x' })
        .expect(200);
      expect(dismissed.body.results[0].errorCode).toBe('BOOKING_EXCEPTION_NOT_FOUND');

      const untouched = await ds
        .getRepository(FutureCommitmentExceptionEntity)
        .findOneByOrFail({ id: entry.id });
      expect(untouched.status).toBe('OPEN');
      const resource = await ds.getRepository(ResourceEntity).findOneByOrFail({ id: source.id });
      expect(resource.isActive).toBe(false);
    });
  });
});
