// @tier standard

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ServiceEntityBuilder } from '../../../test/builders/booking/index';
import { InMemoryNotificationDispatcher } from '../../../test/infrastructure/in-memory-notification-dispatcher';
import { createNotificationIntegrationApp } from '../../../test/utils/notification-integration-app';
import { openSlotAt } from '../../../test/utils/date-helpers';
import { actorHeaders } from '../../../test/utils/actor-headers';
import { BookingModule } from '../../../contexts/booking/booking.module';
import { BookingEntity } from '../../../contexts/booking/infrastructure/entities/booking.entity';
import { BookingLineEntity } from '../../../contexts/booking/infrastructure/entities/booking-line.entity';
import { BookingStatusTransitionEntity } from '../../../contexts/booking/infrastructure/entities/booking-status-transition.entity';
import { ScheduleClosureEntity } from '../../../contexts/booking/infrastructure/entities/schedule-closure.entity';
import { ScheduleOpeningEntity } from '../../../contexts/booking/infrastructure/entities/schedule-opening.entity';
import { ServiceEntity } from '../../../contexts/booking/infrastructure/entities/service.entity';
import {
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
} from '../../../contexts/booking/infrastructure/entities/service-resource-requirement.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
} from '../../../contexts/booking/infrastructure/entities/service-leg.entity';
import { ServiceClassResourcePoolEntity } from '../../../contexts/booking/infrastructure/entities/service-class-resource-pool.entity';
import { FutureCommitmentExceptionEntity } from '../../../contexts/booking/infrastructure/entities/future-commitment-exception.entity';
import { ResourceEntity } from '../../../contexts/booking/infrastructure/entities/resource.entity';
import { BookingLineResourceAssignmentEntity } from '../../../contexts/booking/infrastructure/entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../../../contexts/booking/infrastructure/entities/resource-occupancy.entity';
import { ServiceBookingIntakeSchemaEntity } from '../../../contexts/booking/infrastructure/entities/service-booking-intake-schema.entity';
import { BookingAttendeeEntity } from '../../../contexts/booking/infrastructure/entities/booking-attendee.entity';
import { CustomerEntity } from '../../../contexts/customer/infrastructure/entities/customer.entity';
import { NotificationLogEntity } from '../../../contexts/notification/infrastructure/entities/notification-log.entity';
import { TenantSettings } from '../../../contexts/platform/domain/value-objects/tenant-settings.vo';
import { InMemoryTenantSettingsPort } from '../../../test/infrastructure/in-memory-tenant-settings.port';
import { TENANT_SETTINGS_PORT } from '../../ports/tenant-settings.port';
import { OutboxEventEntity } from './outbox-event.entity';
import { TEST_REGISTRATION_ID } from '../../../test/utils/test-registration-id';

const PLATFORM_KEY = 'outbox-full-topology-test-key-xxxxxx';

// M21-S02: ResourceEntity is required here even though this test doesn't touch resources
// directly — POST /internal/tenants below drives the real outbox → BookingModule's
// TenantProvisionedHandler, which always queries booking.resources on every TenantProvisioned
// event. Omitting it here doesn't fail this test (RoutingInMemoryEventBus swallows handler
// errors, matching production Pub/Sub fire-and-forget), but silently breaks that handler.
// M23-S48: FutureCommitmentExceptionEntity is required because approving a booking now reads the
// booking's open worklist entries (ApproveBookingUseCase), which is exactly what this test drives.
const BOOKING_ENTITIES = [
  BookingEntity,
  BookingLineEntity,
  BookingStatusTransitionEntity,
  ServiceEntity,
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
  ServiceClassResourcePoolEntity,
  ScheduleClosureEntity,
  ScheduleOpeningEntity,
  CustomerEntity,
  ResourceEntity,
  FutureCommitmentExceptionEntity,
  BookingLineResourceAssignmentEntity,
  ResourceOccupancyEntity,
  ServiceBookingIntakeSchemaEntity,
  BookingAttendeeEntity,
] as const;

// TD24-S02 — the one new test exercising the *production* pipeline shape end-to-end: a real HTTP
// booking approval → TypeOrmBookingRepository.save() drains via the real OUTBOX_PUBLISHER (not
// bypassed like every other flow test) → a real shared.outbox row → OutboxRelayService's inline
// dispatch (via EVENT_BUS, overridden here to the routing bus so it reaches a real subscriber
// without needing actual Pub/Sub) → BookingApprovedHandler → NotificationLog row. Flow tests
// elsewhere bypass the real outbox table by design (S02 dual-token override); the abstract
// OutboxPublisher/OutboxRelayService guarantees are S01's job. This is the only test proving the
// two wire up correctly together — catching envelope-serialization drift through the JSONB
// round-trip that neither of the others can.
describe('Outbox full topology: booking approval → real outbox → relay → notification (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let dispatcher: InMemoryNotificationDispatcher;
  let tenantId: string;
  let serviceId: string;

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    process.env['JWT_SECRET'] = 'outbox-full-topology-test-secret-32ch';

    dispatcher = new InMemoryNotificationDispatcher();
    ({ app, ds } = await createNotificationIntegrationApp({
      dispatcher,
      extraModules: [BookingModule],
      extraEntities: [...BOOKING_ENTITIES],
      withRequestInterceptor: true,
      useRealOutbox: true,
    }));

    const slug = `outbox-topology-${Date.now()}`;
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: 'Outbox Full Topology',
        slug,
        adminEmail: `admin-${Date.now()}@lavacar.com.br`,
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
        timezone: 'America/Sao_Paulo',
      })
      .expect(201);
    tenantId = body.tenantId as string;

    const svc = new ServiceEntityBuilder()
      .withTenantId(tenantId)
      .withName('Lavagem Completa')
      .withPriceAmount('100.00')
      .withDurationMinutes(30)
      .withIsActive(true)
      .build();
    await ds.getRepository(ServiceEntity).save(svc);
    serviceId = svc.id;
  });

  afterAll(async () => {
    delete process.env['PLATFORM_ADMIN_KEY'];
    delete process.env['JWT_SECRET'];
    await app.close();
  });

  it('drives one booking approval end-to-end through the real outbox and relay to a notification log', async () => {
    const contactEmail = 'joao-full-topology@example.com';
    const { body: created } = await request(app.getHttpServer())
      .post('/bookings')
      .set({ 'x-tenant-id': tenantId, 'x-correlation-id': 'outbox-full-topology-corr' })
      .send({
        contactEmail,
        contactName: 'João Silva',
        contactPhone: '+5531999999999',
        scheduledAt: openSlotAt(2, 13),
        serviceIds: [serviceId],
      })
      .expect(201);

    const staffId = '20000000-0000-4000-8000-000000009901';
    await request(app.getHttpServer())
      .patch(`/bookings/${created.bookingId}/approve`)
      .set(actorHeaders(tenantId, staffId, 'MANAGER'))
      .send({})
      .expect(200);

    // Inline dispatch is awaited inside the after-commit callback — by the time the HTTP call
    // above resolved, the real outbox row was already written AND relayed.
    const outboxRows = await ds
      .getRepository(OutboxEventEntity)
      .find({ where: { tenantId, eventName: 'BookingApproved' } });
    expect(outboxRows).toHaveLength(1);
    expect(outboxRows[0].publishedAt).not.toBeNull();
    const payload = outboxRows[0].payload as {
      eventName: string;
      tenantId: string;
      data: { bookingId: string };
    };
    expect(payload.eventName).toBe('BookingApproved');
    expect(payload.tenantId).toBe(tenantId);
    expect(payload.data.bookingId).toBe(created.bookingId);

    const logs = await ds
      .getRepository(NotificationLogEntity)
      .find({ where: { tenantId, recipientEmail: contactEmail } });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.some((l) => l.status === 'SENT')).toBe(true);
  });

  // TD65: a tenant with autoApproveEnabled books straight to APPROVED. Through the real outbox and
  // relay that must be exactly one BookingApproved (approvedBy null, surviving the JSONB
  // round-trip), no BookingRequested, one customer email and no manager email.
  it('auto-confirms a booking end-to-end: one BookingApproved, no BookingRequested, no manager email', async () => {
    const slug = `outbox-auto-${Date.now()}`;
    const { body: tenant } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: 'Outbox Auto Confirm',
        slug,
        adminEmail: `admin-auto-${Date.now()}@lavacar.com.br`,
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
        timezone: 'America/Sao_Paulo',
      })
      .expect(201);
    const autoTenantId = tenant.tenantId as string;
    const svc = new ServiceEntityBuilder()
      .withTenantId(autoTenantId)
      .withName('Lavagem Automática')
      .withPriceAmount('100.00')
      .withDurationMinutes(30)
      .withIsActive(true)
      .build();
    await ds.getRepository(ServiceEntity).save(svc);
    // This app overrides TENANT_SETTINGS_PORT with the in-memory port (the request interceptor
    // reads settings from it), so the tenant default is set there, not through PATCH /tenants/settings.
    const defaults = TenantSettings.default().toJSON();
    app.get<InMemoryTenantSettingsPort>(TENANT_SETTINGS_PORT).set(autoTenantId, {
      ...defaults,
      booking: { ...defaults.booking, autoApproveEnabled: true },
    });

    const contactEmail = 'joao-auto-confirm@example.com';
    const { body: created } = await request(app.getHttpServer())
      .post('/bookings')
      .set({ 'x-tenant-id': autoTenantId, 'x-correlation-id': 'outbox-auto-confirm-corr' })
      .send({
        contactEmail,
        contactName: 'João Silva',
        contactPhone: '+5531999999999',
        scheduledAt: openSlotAt(2, 13),
        serviceIds: [svc.id],
      })
      .expect(201);
    expect(created.status).toBe('APPROVED');

    const outbox = ds.getRepository(OutboxEventEntity);
    const approved = await outbox.find({
      where: { tenantId: autoTenantId, eventName: 'BookingApproved' },
    });
    expect(approved).toHaveLength(1);
    expect(approved[0].publishedAt).not.toBeNull();
    const payload = approved[0].payload as {
      data: { bookingId: string; approvedBy: string | null };
    };
    expect(payload.data.bookingId).toBe(created.bookingId);
    expect(payload.data.approvedBy).toBeNull();
    expect(
      await outbox.count({ where: { tenantId: autoTenantId, eventName: 'BookingRequested' } }),
    ).toBe(0);

    const logs = await ds
      .getRepository(NotificationLogEntity)
      .find({ where: { tenantId: autoTenantId } });
    const customerLogs = logs.filter((l) => l.notificationType === 'booking-approved-customer');
    expect(customerLogs).toHaveLength(1);
    expect(customerLogs[0].recipientEmail).toBe(contactEmail);
    expect(customerLogs[0].status).toBe('SENT');
    expect(logs.filter((l) => l.notificationType.startsWith('booking-requested'))).toHaveLength(0);
  });
});
