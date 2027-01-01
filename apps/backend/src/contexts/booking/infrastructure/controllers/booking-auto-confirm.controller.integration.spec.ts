// @tier critical

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  ResourceEntityBuilder,
  ServiceEntityBuilder,
  ServiceResourceRequirementEntityBuilder,
} from '../../../../test/builders/booking/index';
import { CustomerEntityBuilder } from '../../../../test/builders/customer/index';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { nextOpenInstant, openSlotAt } from '../../../../test/utils/date-helpers';
import { InMemoryTenantSettingsPort } from '../../../../test/infrastructure/in-memory-tenant-settings.port';
import { TENANT_SETTINGS_PORT } from '../../../../shared/ports/tenant-settings.port';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { PlatformModule } from '../../../platform/platform.module';
import { TenantSettings } from '../../../platform/domain/value-objects/tenant-settings.vo';
import { ExpireBookingHoldsJob } from '../../application/jobs/expire-booking-holds.job';
import { CustomerEntity } from '../../../customer/infrastructure/entities/customer.entity';
import { ResourceType } from '../../domain/resource.types';
import { ResourceEntity } from '../entities/resource.entity';
import { ServiceEntity } from '../entities/service.entity';
import { ServiceResourceRequirementEntity } from '../entities/service-resource-requirement.entity';
import { BookingEntity } from '../entities/booking.entity';
import { BookingStatusTransitionEntity } from '../entities/booking-status-transition.entity';
import { ResourceOccupancyEntity } from '../entities/resource-occupancy.entity';

const TEST_KEY = 'booking-auto-confirm-key-booking-xxxx'; // 36 chars
const STAFF_ID = '20000000-0000-4000-8000-000000000003';

function guestHeaders(tenantId: string) {
  return { 'x-tenant-id': tenantId, 'x-correlation-id': '01980000-0000-7000-8000-0000000000c2' };
}

describe('BookingController auto-confirm (integration)', () => {
  let app: INestApplication;
  let ds: Awaited<ReturnType<typeof createBookingIntegrationApp>>['ds'];
  const settingsPort = new InMemoryTenantSettingsPort();

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = TEST_KEY;
    ({ app, ds } = await createBookingIntegrationApp({
      extraModules: [PlatformModule],
      overrideProviders: [{ provide: TENANT_SETTINGS_PORT, useValue: settingsPort }],
    }));
  });

  afterAll(async () => {
    delete process.env['PLATFORM_ADMIN_KEY'];
    await app.close();
  });

  // TD65 — a one-off books straight to APPROVED when every service resolves to AUTO_CONFIRM. The
  // request interceptor reads tenant settings from the in-memory port overridden below (the same
  // way booking-list.controller.integration.spec.ts does), so flipping it between requests proves
  // nothing is cached on the service or the booking. Each test books in its own fresh tenant.
  describe('POST /bookings — AUTO_CONFIRM (TD65)', () => {
    let tenantSeq = 0;

    const setBookingSettings = (tenantId: string, booking: Record<string, unknown>) => {
      const defaults = TenantSettings.default().toJSON();
      settingsPort.set(tenantId, { ...defaults, booking: { ...defaults.booking, ...booking } });
    };

    const setAutoApprove = (tenantId: string, enabled: boolean) =>
      setBookingSettings(tenantId, { autoApproveEnabled: enabled });

    const provision = async (autoApproveEnabled: boolean) => {
      tenantSeq += 1;
      const { body } = await request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Platform-Admin-Key', TEST_KEY)
        .send({
          name: `Auto Confirm ${tenantSeq}`,
          slug: `auto-confirm-${Date.now()}-${tenantSeq}`,
          adminEmail: `auto${tenantSeq}@booking.test`,
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        })
        .expect(201);
      const tenantId = body.tenantId as string;
      setAutoApprove(tenantId, autoApproveEnabled);
      const service = new ServiceEntityBuilder()
        .withTenantId(tenantId)
        .withName('Lavagem Automática')
        .withPriceAmount('100.00')
        .withDurationMinutes(30)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(service);
      return { tenantId, serviceId: service.id };
    };

    const addService = async (
      tenantId: string,
      mode: 'AUTO_CONFIRM' | 'MANUAL_APPROVAL' | null,
    ): Promise<string> => {
      const service = new ServiceEntityBuilder()
        .withTenantId(tenantId)
        .withName(`Serviço ${mode ?? 'default'}`)
        .withPriceAmount('80.00')
        .withDurationMinutes(30)
        .withDefaultApprovalMode(mode)
        .withIsActive(true)
        .build();
      await ds.getRepository(ServiceEntity).save(service);
      return service.id;
    };

    // A service that needs one ROOM, so the booking takes a real resource occupancy instead of the
    // non-exclusive LOCATION fallback the plain `provision` service gets.
    const addResourceBackedService = async (
      tenantId: string,
      mode: 'AUTO_CONFIRM' | 'MANUAL_APPROVAL' | null,
    ): Promise<string> => {
      const serviceId = await addService(tenantId, mode);
      await ds
        .getRepository(ResourceEntity)
        .save(
          new ResourceEntityBuilder()
            .withTenantId(tenantId)
            .withType(ResourceType.ROOM)
            .withName('Sala 1')
            .build(),
        );
      await ds
        .getRepository(ServiceResourceRequirementEntity)
        .save(
          new ServiceResourceRequirementEntityBuilder()
            .withTenantId(tenantId)
            .withServiceId(serviceId)
            .withResourceType(ResourceType.ROOM)
            .withSelectionMode('AUTO_ANY')
            .build(),
        );
      return serviceId;
    };

    const occupancyOf = (tenantId: string) =>
      ds.getRepository(ResourceOccupancyEntity).find({ where: { tenantId } });

    const book = (tenantId: string, serviceIds: string[], at = openSlotAt(5, 9), expected = 201) =>
      request(app.getHttpServer())
        .post('/bookings')
        .set(guestHeaders(tenantId))
        .send({
          contactEmail: 'auto@example.com',
          contactName: 'Auto Confirm',
          contactPhone: '+5531999999999',
          scheduledAt: at,
          serviceIds,
        })
        .expect(expected);

    it('creates an APPROVED guest booking with no approver, a COMMITTED occupancy and no transition row', async () => {
      const { tenantId, serviceId: svcId } = await provision(true);

      const { body } = await book(tenantId, [svcId]);

      expect(body.status).toBe('APPROVED');
      const row = await ds
        .getRepository(BookingEntity)
        .findOneOrFail({ where: { id: body.bookingId, tenantId } });
      expect(row.status).toBe('APPROVED');
      expect(row.type).toBe('GUEST');
      expect(row.approvedBy).toBeNull();
      expect(row.approvedAt).not.toBeNull();
      expect(row.createdByStaffId).toBeNull();

      const occupancy = await ds
        .getRepository(ResourceOccupancyEntity)
        .find({ where: { tenantId } });
      expect(occupancy.length).toBeGreaterThan(0);
      expect(occupancy.every((o) => o.lockState === 'COMMITTED' && o.holdExpiresAt === null)).toBe(
        true,
      );
      // Negative guarantee: creation is not a transition, so no audit row is written.
      expect(
        await ds
          .getRepository(BookingStatusTransitionEntity)
          .count({ where: { tenantId, bookingId: body.bookingId } }),
      ).toBe(0);
    });

    it('creates an APPROVED CUSTOMER booking through POST /bookings/authenticated', async () => {
      const { tenantId, serviceId: svcId } = await provision(true);
      const customer = new CustomerEntityBuilder()
        .withTenantId(tenantId)
        .withEmail('cliente@auto-confirm.test')
        .withName('Cliente Auto')
        .withPhone('+5531988888888')
        .build();
      await ds.getRepository(CustomerEntity).save(customer);

      const { body } = await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantId, customer.id, 'CUSTOMER'))
        .send({ scheduledAt: openSlotAt(5, 9), serviceIds: [svcId] })
        .expect(201);

      expect(body.status).toBe('APPROVED');
      const row = await ds
        .getRepository(BookingEntity)
        .findOneOrFail({ where: { id: body.bookingId, tenantId } });
      expect(row.type).toBe('CUSTOMER');
      expect(row.customerId).toBe(customer.id);
      expect(row.approvedBy).toBeNull();
      expect(row.approvedAt).not.toBeNull();
      expect(row.createdByStaffId).toBeNull();

      const occupancy = await occupancyOf(tenantId);
      expect(occupancy.length).toBeGreaterThan(0);
      expect(occupancy.every((o) => o.lockState === 'COMMITTED' && o.holdExpiresAt === null)).toBe(
        true,
      );
      expect(
        await ds
          .getRepository(BookingStatusTransitionEntity)
          .count({ where: { tenantId, bookingId: body.bookingId } }),
      ).toBe(0);
    });

    it('follows the tenant default live: off → PENDING, on → APPROVED, off again → PENDING', async () => {
      const { tenantId, serviceId: svcId } = await provision(false);

      expect((await book(tenantId, [svcId], openSlotAt(5, 9))).body.status).toBe('PENDING');
      setAutoApprove(tenantId, true);
      expect((await book(tenantId, [svcId], openSlotAt(6, 9))).body.status).toBe('APPROVED');
      setAutoApprove(tenantId, false);
      expect((await book(tenantId, [svcId], openSlotAt(7, 9))).body.status).toBe('PENDING');
    });

    // The hold-expiry job cancels PENDING requests nobody decided; a booking born APPROVED holds a
    // COMMITTED slot with no expiry and must survive it however late it runs.
    it('survives the hold-expiry job: no hold to expire, the booking stays APPROVED', async () => {
      const { tenantId, serviceId: svcId } = await provision(true);
      const { body } = await book(tenantId, [svcId]);
      const aYearFromNow = new Date(Date.now() + 365 * 86_400_000);

      const expired = await app.get(ExpireBookingHoldsJob).expireForTenant(tenantId, aYearFromNow);

      expect(expired).toBe(0);
      const row = await ds
        .getRepository(BookingEntity)
        .findOneOrFail({ where: { id: body.bookingId, tenantId } });
      expect(row.status).toBe('APPROVED');
    });

    it('lets a service AUTO_CONFIRM override win over a tenant default that is off', async () => {
      const { tenantId } = await provision(false);
      const autoId = await addService(tenantId, 'AUTO_CONFIRM');

      expect((await book(tenantId, [autoId])).body.status).toBe('APPROVED');
    });

    it('keeps a resource-backed MANUAL_APPROVAL service PENDING with a HOLD and an expiry, even when the tenant default is on', async () => {
      const { tenantId } = await provision(true);
      const manualId = await addResourceBackedService(tenantId, 'MANUAL_APPROVAL');

      const { body } = await book(tenantId, [manualId]);

      expect(body.status).toBe('PENDING');
      const occupancy = await occupancyOf(tenantId);
      expect(occupancy).toHaveLength(1);
      expect(occupancy[0].lockState).toBe('HOLD');
      expect(occupancy[0].holdExpiresAt).not.toBeNull();
    });

    it('keeps a degenerate MANUAL_APPROVAL service PENDING on the non-exclusive REQUESTED row with no expiry', async () => {
      const { tenantId } = await provision(true);
      const manualId = await addService(tenantId, 'MANUAL_APPROVAL');

      const { body } = await book(tenantId, [manualId]);

      expect(body.status).toBe('PENDING');
      const occupancy = await occupancyOf(tenantId);
      expect(occupancy.length).toBeGreaterThan(0);
      expect(occupancy.every((o) => o.lockState === 'REQUESTED' && o.holdExpiresAt === null)).toBe(
        true,
      );
    });

    it('keeps a mixed basket PENDING with a HOLD when one of its services is manual', async () => {
      const { tenantId } = await provision(false);
      const autoId = await addService(tenantId, 'AUTO_CONFIRM');
      const manualId = await addResourceBackedService(tenantId, 'MANUAL_APPROVAL');

      const { body } = await book(tenantId, [autoId, manualId]);

      expect(body.status).toBe('PENDING');
      const occupancy = await occupancyOf(tenantId);
      expect(occupancy.some((o) => o.lockState === 'HOLD' && o.holdExpiresAt !== null)).toBe(true);
      expect(occupancy.some((o) => o.lockState === 'COMMITTED')).toBe(false);
    });

    describe.each([
      ['a resource-backed', true],
      ['a degenerate (LOCATION fallback)', false],
    ])('two simultaneous auto-confirmed requests for %s service', (_label, resourceBacked) => {
      it('let exactly one take the slot and refuse the other with BOOKING_SLOT_UNAVAILABLE', async () => {
        const { tenantId, serviceId: plainId } = await provision(true);
        const svcId = resourceBacked ? await addResourceBackedService(tenantId, null) : plainId;
        const send = (email: string) =>
          request(app.getHttpServer())
            .post('/bookings')
            .set(guestHeaders(tenantId))
            .send({
              contactEmail: email,
              contactName: 'Concurrent',
              contactPhone: '+5531999999999',
              scheduledAt: openSlotAt(6, 9),
              serviceIds: [svcId],
            });

        const results = await Promise.all([send('a@example.com'), send('b@example.com')]);

        expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(results.find((r) => r.status === 409)?.body.code).toBe('BOOKING_SLOT_UNAVAILABLE');
        expect(
          await ds.getRepository(BookingEntity).count({ where: { tenantId, status: 'APPROVED' } }),
        ).toBe(1);
        // One booking's occupancy set only: the loser left nothing behind.
        const occupancy = await occupancyOf(tenantId);
        expect(occupancy.length).toBeGreaterThan(0);
        expect(occupancy.every((o) => o.lockState === 'COMMITTED')).toBe(true);
      });
    });

    it('still refuses a STAFF token on /bookings/authenticated, even for an auto-confirm tenant', async () => {
      const { tenantId, serviceId: svcId } = await provision(true);

      await request(app.getHttpServer())
        .post('/bookings/authenticated')
        .set(actorHeaders(tenantId, STAFF_ID, 'MANAGER'))
        .send({ scheduledAt: openSlotAt(5, 9), serviceIds: [svcId] })
        .expect(404);
      expect(await ds.getRepository(BookingEntity).count({ where: { tenantId } })).toBe(0);
    });

    it('tenant isolation: tenant A on and tenant B off each resolve from their own default', async () => {
      const a = await provision(true);
      const b = await provision(false);

      expect((await book(a.tenantId, [a.serviceId])).body.status).toBe('APPROVED');
      expect((await book(b.tenantId, [b.serviceId])).body.status).toBe('PENDING');
      // A service of tenant B is not bookable through tenant A.
      await book(a.tenantId, [b.serviceId], openSlotAt(5, 10), 400);
    });

    it("does not let a manual-default tenant book another tenant's explicitly AUTO_CONFIRM service", async () => {
      const manualTenant = await provision(false);
      const autoTenant = await provision(true);
      const foreignAutoServiceId = await addService(autoTenant.tenantId, 'AUTO_CONFIRM');

      await book(manualTenant.tenantId, [foreignAutoServiceId], openSlotAt(5, 10), 400);

      expect(
        await ds.getRepository(BookingEntity).count({ where: { tenantId: manualTenant.tenantId } }),
      ).toBe(0);
      expect(
        await ds.getRepository(BookingEntity).count({ where: { tenantId: autoTenant.tenantId } }),
      ).toBe(0);
      expect(await occupancyOf(manualTenant.tenantId)).toHaveLength(0);
    });

    it('still refuses a start inside the minimum notice (auto-confirm exempts nothing)', async () => {
      const { tenantId, serviceId: svcId } = await provision(true);
      setBookingSettings(tenantId, { autoApproveEnabled: true, minBookingAdvanceHours: 24 * 30 });

      await book(tenantId, [svcId], openSlotAt(5, 9), 422);
    });

    describe('what an auto-confirmed booking looks like afterwards', () => {
      let tenantId: string;
      let svcId: string;
      let customerId: string;
      let bookingId: string;
      const slot = openSlotAt(5, 9);

      beforeAll(async () => {
        ({ tenantId, serviceId: svcId } = await provision(true));
        const customer = new CustomerEntityBuilder()
          .withTenantId(tenantId)
          .withEmail('after@auto-confirm.test')
          .withName('Cliente Depois')
          .withPhone('+5531977777777')
          .build();
        await ds.getRepository(CustomerEntity).save(customer);
        customerId = customer.id;
        const { body } = await request(app.getHttpServer())
          .post('/bookings/authenticated')
          .set(actorHeaders(tenantId, customerId, 'CUSTOMER'))
          .send({ scheduledAt: slot, serviceIds: [svcId] })
          .expect(201);
        bookingId = body.bookingId as string;
      });

      it('is absent from the staff PENDING queue and present as APPROVED', async () => {
        const pending = await request(app.getHttpServer())
          .get('/bookings?status=PENDING')
          .set(actorHeaders(tenantId, STAFF_ID, 'MANAGER'))
          .expect(200);
        expect((pending.body.items as { id: string }[]).map((i) => i.id)).not.toContain(bookingId);

        const approved = await request(app.getHttpServer())
          .get('/bookings?status=APPROVED')
          .set(actorHeaders(tenantId, STAFF_ID, 'MANAGER'))
          .expect(200);
        expect((approved.body.items as { id: string }[]).map((i) => i.id)).toContain(bookingId);
      });

      it("shows up as APPROVED in the customer's own list", async () => {
        const { body } = await request(app.getHttpServer())
          .get('/bookings')
          .set(actorHeaders(tenantId, customerId, 'CUSTOMER'))
          .expect(200);

        const item = (body.items as { id: string; status: string }[]).find(
          (i) => i.id === bookingId,
        );
        expect(item?.status).toBe('APPROVED');
      });

      it('has a customer detail that is APPROVED with the effective cancellation deadline', async () => {
        const { body } = await request(app.getHttpServer())
          .get(`/bookings/${bookingId}`)
          .set(actorHeaders(tenantId, customerId, 'CUSTOMER'))
          .expect(200);

        expect(body.status).toBe('APPROVED');
        // The tenant default window is 48 hours: self-cancel is allowed until 48h before the start.
        expect(new Date(body.cancellableUntil).getTime()).toBe(
          new Date(slot).getTime() - 48 * 3_600_000,
        );
      });

      it('has a staff detail with a null approvedBy and no creator', async () => {
        const { body } = await request(app.getHttpServer())
          .get(`/bookings/${bookingId}`)
          .set(actorHeaders(tenantId, STAFF_ID, 'MANAGER'))
          .expect(200);

        expect(body.status).toBe('APPROVED');
        expect(body.approvedBy).toBeNull();
      });

      it('refuses staff approval: it is already APPROVED', async () => {
        await request(app.getHttpServer())
          .patch(`/bookings/${bookingId}/approve`)
          .set(actorHeaders(tenantId, STAFF_ID, 'MANAGER'))
          .expect(422);
      });

      it('can be rescheduled by its own customer and stays APPROVED', async () => {
        const newSlot = openSlotAt(8, 10);
        const { body } = await request(app.getHttpServer())
          .patch(`/bookings/${bookingId}/reschedule-customer`)
          .set(actorHeaders(tenantId, customerId, 'CUSTOMER'))
          .send({ scheduledAt: newSlot })
          .expect(200);

        expect(body.status).toBe('APPROVED');
        expect(body.scheduledAt).toBe(new Date(newSlot).toISOString());
        const row = await ds
          .getRepository(BookingEntity)
          .findOneOrFail({ where: { id: bookingId, tenantId } });
        expect(row.approvedBy).toBeNull();
        // The occupancy moved with the booking and is still a COMMITTED, non-expiring lock.
        const occupancy = await occupancyOf(tenantId);
        const moved = occupancy.filter((o) => o.startsAt.getTime() === new Date(newSlot).getTime());
        expect(moved.length).toBeGreaterThan(0);
        expect(moved.every((o) => o.lockState === 'COMMITTED' && o.holdExpiresAt === null)).toBe(
          true,
        );
        expect(occupancy.some((o) => o.startsAt.getTime() === new Date(slot).getTime())).toBe(
          false,
        );
      });

      it('can still be rescheduled by staff and stays APPROVED', async () => {
        const newSlot = openSlotAt(7, 10);
        const { body } = await request(app.getHttpServer())
          .patch(`/bookings/${bookingId}/reschedule-admin`)
          .set(actorHeaders(tenantId, STAFF_ID, 'MANAGER'))
          .send({ scheduledAt: newSlot })
          .expect(200);

        expect(body.status).toBe('APPROVED');
        expect(body.scheduledAt).toBe(new Date(newSlot).toISOString());
      });

      // Consequence accepted in the TD65 decision record: APPROVED from birth, so the 48h
      // cancellation window applies from the start (a PENDING booking is cancellable any time).
      it('cannot be self-cancelled by the customer inside the 48h window', async () => {
        const { body: near } = await request(app.getHttpServer())
          .post('/bookings/authenticated')
          .set(actorHeaders(tenantId, customerId, 'CUSTOMER'))
          .send({ scheduledAt: nextOpenInstant(1), serviceIds: [svcId] })
          .expect(201);
        expect(near.status).toBe('APPROVED');

        await request(app.getHttpServer())
          .patch(`/bookings/${near.bookingId}/cancel-customer`)
          .set(actorHeaders(tenantId, customerId, 'CUSTOMER'))
          .expect(422);
      });
    });
  });
});
