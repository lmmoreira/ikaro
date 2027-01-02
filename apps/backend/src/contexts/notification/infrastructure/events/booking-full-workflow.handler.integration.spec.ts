// @tier standard

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IEventBus, EVENT_BUS } from '../../../../shared/ports/event-bus.port';
import { InMemoryNotificationDispatcher } from '../../../../test/infrastructure/in-memory-notification-dispatcher';
import { openSlotAt } from '../../../../test/utils/date-helpers';
import { createNotificationIntegrationApp } from '../../../../test/utils/notification-integration-app';
import { ServiceEntityBuilder } from '../../../../test/builders/booking/service-entity.builder';
import { CustomerEntityBuilder } from '../../../../test/builders/customer/customer-entity.builder';
import { BookingEntity } from '../../../booking/infrastructure/entities/booking.entity';
import { FutureCommitmentExceptionEntity } from '../../../booking/infrastructure/entities/future-commitment-exception.entity';
import { BookingLineEntity } from '../../../booking/infrastructure/entities/booking-line.entity';
import { BookingStatusTransitionEntity } from '../../../booking/infrastructure/entities/booking-status-transition.entity';
import { ServiceEntity } from '../../../booking/infrastructure/entities/service.entity';
import {
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
} from '../../../booking/infrastructure/entities/service-resource-requirement.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
} from '../../../booking/infrastructure/entities/service-leg.entity';
import { ServiceClassResourcePoolEntity } from '../../../booking/infrastructure/entities/service-class-resource-pool.entity';
import { ScheduleClosureEntity } from '../../../booking/infrastructure/entities/schedule-closure.entity';
import { ScheduleOpeningEntity } from '../../../booking/infrastructure/entities/schedule-opening.entity';
import { ResourceEntity } from '../../../booking/infrastructure/entities/resource.entity';
import { BookingLineResourceAssignmentEntity } from '../../../booking/infrastructure/entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../../../booking/infrastructure/entities/resource-occupancy.entity';
import { ServiceBookingIntakeSchemaEntity } from '../../../booking/infrastructure/entities/service-booking-intake-schema.entity';
import { BookingAttendeeEntity } from '../../../booking/infrastructure/entities/booking-attendee.entity';
import { BookingModule } from '../../../booking/booking.module';
import { CustomerEntity } from '../../../customer/infrastructure/entities/customer.entity';
import { NotificationLogEntity } from '../entities/notification-log.entity';
import { StaffEntity } from '../../../staff/infrastructure/entities/staff.entity';
import { LoyaltyModule } from '../../../loyalty/loyalty.module';
import { LoyaltyEntryEntity } from '../../../loyalty/infrastructure/entities/loyalty-entry.entity';
import { LoyaltyBalanceEntity } from '../../../loyalty/infrastructure/entities/loyalty-balance.entity';
import { LoyaltyRedemptionEntity } from '../../../loyalty/infrastructure/entities/loyalty-redemption.entity';
import { BalanceExpiryLogEntity } from '../../../loyalty/infrastructure/entities/balance-expiry-log.entity';
import { ServicePointsEarned } from '../../../loyalty/domain/events/service-points-earned.event';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';

const PLATFORM_KEY = 'full-workflow-notif-key-xxxxxxxxxx';

// M21-S02: ResourceEntity is required even though this test doesn't touch resources directly —
// POST /internal/tenants below drives BookingModule's TenantProvisionedHandler, which always
// queries booking.resources on every TenantProvisioned event.
const BOOKING_ENTITIES = [
  BookingEntity,
  BookingLineEntity,
  BookingStatusTransitionEntity,
  FutureCommitmentExceptionEntity,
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
  BookingLineResourceAssignmentEntity,
  ResourceOccupancyEntity,
  ServiceBookingIntakeSchemaEntity,
  BookingAttendeeEntity,
] as const;

const LOYALTY_ENTITIES = [
  LoyaltyEntryEntity,
  LoyaltyBalanceEntity,
  LoyaltyRedemptionEntity,
  BalanceExpiryLogEntity,
] as const;

describe('Story: full booking lifecycle → event bus → all notification emails dispatched (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let dispatcher: InMemoryNotificationDispatcher;
  let eventBus: IEventBus;
  let tenantId: string;
  let adminEmail: string;
  let staffId: string;
  let customerId: string;
  let customerEmail: string;
  let serviceId: string;

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    process.env['JWT_SECRET'] = 'booking-full-workflow-notif-test-secret-32c';

    dispatcher = new InMemoryNotificationDispatcher();
    ({ app, ds } = await createNotificationIntegrationApp({
      dispatcher,
      extraModules: [BookingModule, LoyaltyModule],
      extraEntities: [...BOOKING_ENTITIES, ...LOYALTY_ENTITIES],
      withRequestInterceptor: true,
    }));

    eventBus = app.get<IEventBus>(EVENT_BUS);

    const slug = `bfw-${Date.now()}`;
    adminEmail = `admin-bfw-${Date.now()}@lavacar.com.br`;

    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: 'Full Workflow Notif',
        slug,
        adminEmail,
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
        timezone: 'America/Sao_Paulo',
      })
      .expect(201);

    tenantId = body.tenantId as string;

    // Dispatched after commit, before the HTTP call resolves — the full TenantProvisioned →
    // StaffInvited chain (including the staff-invitation email) is complete when 201 returns.
    const manager = await ds
      .getRepository(StaffEntity)
      .findOne({ where: { tenantId, role: 'MANAGER' } });
    staffId = manager!.id;

    const service = new ServiceEntityBuilder()
      .withTenantId(tenantId)
      .withName('Lavagem Premium')
      .withDurationMinutes(60)
      .withLoyaltyPointsValue(10)
      .build();
    await ds.getRepository(ServiceEntity).save(service);
    serviceId = service.id;

    customerId = uuidv7();
    customerEmail = `customer-bfw-${Date.now()}@example.com`;
    await ds
      .getRepository(CustomerEntity)
      .save(
        new CustomerEntityBuilder()
          .withId(customerId)
          .withTenantId(tenantId)
          .withEmail(customerEmail)
          .withPhone('+5531999888777')
          .build(),
      );
  });

  afterAll(async () => {
    await app.close();
    delete process.env['PLATFORM_ADMIN_KEY'];
    delete process.env['JWT_SECRET'];
  });

  it('full booking lifecycle: STAFF_INVITED + all 6 booking notification types + SERVICE_POINTS_EARNED dispatched', async () => {
    // 1. Authenticated customer creates booking
    const { body: b1 } = await request(app.getHttpServer())
      .post('/bookings/authenticated')
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', customerId)
      .set('X-Actor-Type', 'CUSTOMER')
      .set('X-Actor-Role', 'CUSTOMER')
      .send({ scheduledAt: openSlotAt(4, 10), serviceIds: [serviceId] })
      .expect(201);

    const booking1Id = b1.bookingId as string;

    // 2. Staff requests more info (booking1: PENDING → INFO_REQUESTED)
    await request(app.getHttpServer())
      .patch(`/bookings/${booking1Id}/request-info`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .send({ message: 'Please provide clear photos of the vehicle damage area' })
      .expect(200);

    // 3. Customer submits info (booking1: INFO_REQUESTED → PENDING)
    await request(app.getHttpServer())
      .patch(`/bookings/${booking1Id}/submit-info`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', customerId)
      .set('X-Actor-Type', 'CUSTOMER')
      .set('X-Actor-Role', 'CUSTOMER')
      .send({ response: 'Here are the photos you requested' })
      .expect(200);

    // 4. Staff approves (booking1: PENDING → APPROVED)
    await request(app.getHttpServer())
      .patch(`/bookings/${booking1Id}/approve`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .expect(200);

    // 5. Guest creates a second booking (for rejection flow)
    const contactEmail = `guest-bfw-${Date.now()}@example.com`;
    const { body: b2 } = await request(app.getHttpServer())
      .post('/bookings')
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .send({
        contactEmail,
        contactName: 'Ana Costa',
        contactPhone: '+5531998765432',
        scheduledAt: openSlotAt(2, 14),
        serviceIds: [serviceId],
      })
      .expect(201);

    const booking2Id = b2.bookingId as string;

    // 6. Staff rejects guest booking (booking2: PENDING → REJECTED)
    await request(app.getHttpServer())
      .patch(`/bookings/${booking2Id}/reject`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .send({ reason: 'Selected slot is no longer available at that date' })
      .expect(200);

    // 7. Admin cancels booking1 (APPROVED → CANCELLED)
    await request(app.getHttpServer())
      .patch(`/bookings/${booking1Id}/cancel-admin`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .send({ reason: 'Schedule conflict' })
      .expect(200);

    // 8. Guest creates booking3 for reschedule test
    const booking3GuestEmail = `guest3-bfw-${Date.now()}@example.com`;
    const { body: b3 } = await request(app.getHttpServer())
      .post('/bookings')
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .send({
        contactEmail: booking3GuestEmail,
        contactName: 'Pedro Santos',
        contactPhone: '+5531997654321',
        scheduledAt: openSlotAt(3, 10),
        serviceIds: [serviceId],
      })
      .expect(201);
    const booking3Id = b3.bookingId as string;

    // 9. Approve booking3
    await request(app.getHttpServer())
      .patch(`/bookings/${booking3Id}/approve`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .expect(200);

    // 10. Reschedule booking3 → BookingRescheduled
    await request(app.getHttpServer())
      .patch(`/bookings/${booking3Id}/reschedule-admin`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .send({ scheduledAt: openSlotAt(7, 10) })
      .expect(200);

    // 11. Authenticated customer creates booking4 → approve → complete
    //     Full chain: BookingCompleted → RecordLoyaltyEntries → ServicePointsEarned → email
    const { body: b4 } = await request(app.getHttpServer())
      .post('/bookings/authenticated')
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', customerId)
      .set('X-Actor-Type', 'CUSTOMER')
      .set('X-Actor-Role', 'CUSTOMER')
      .send({ scheduledAt: openSlotAt(8, 10), serviceIds: [serviceId] })
      .expect(201);
    const booking4Id = b4.bookingId as string;

    await request(app.getHttpServer())
      .patch(`/bookings/${booking4Id}/approve`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .expect(200);

    const { body: bk4 } = await request(app.getHttpServer())
      .get(`/bookings/${booking4Id}`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/bookings/${booking4Id}/complete`)
      .set('X-Tenant-ID', tenantId)
      .set('X-Correlation-ID', '01980000-0000-7000-8000-0000000000c2')
      .set('X-Actor-ID', staffId)
      .set('X-Actor-Type', 'STAFF')
      .set('X-Actor-Role', 'MANAGER')
      .send({
        lines: (bk4.lines as Array<{ lineId: string; priceAtBooking: { amount: number } }>).map(
          (l) => ({ lineId: l.lineId, actualPriceCharged: l.priceAtBooking.amount }),
        ),
        afterServicePhotoUrls: [],
      })
      .expect(200);

    // Dispatched after commit, before the HTTP call resolves — after the last HTTP call every
    // notification (including the 2-hop BookingCompleted → ServicePointsEarned chain) is already
    // dispatched.

    // Assert all notification types present in DB
    const logs = await ds.getRepository(NotificationLogEntity).find({ where: { tenantId } });
    const logTypes = logs.map((l) => l.notificationType);
    expect(logTypes).toContain('staff-invitation');
    expect(logTypes).toContain('booking-requested-admin');
    expect(logTypes).toContain('booking-requested-customer');
    expect(logTypes).toContain('booking-info-requested-customer');
    expect(logTypes).toContain('booking-info-submitted-admin');
    expect(logTypes).toContain('booking-approved-customer');
    expect(logTypes).toContain('booking-rejected-customer');
    expect(logTypes).toContain('booking-cancelled-customer');
    expect(logTypes).toContain('booking-cancelled-admin');
    expect(logTypes).toContain('booking-rescheduled-customer');
    expect(logTypes).toContain('booking-rescheduled-admin');
    expect(logTypes).toContain('service-points-earned');

    // Assert recipients — by notificationType (= NotificationTemplateKey) and recipient email,
    // never by parsing subject text. Subject content is sourced from ILocalizationPort and is
    // free to change wording without breaking this test (TD02-S10).
    const d = dispatcher.dispatched;

    const staffMsg = d.find(
      (m) => m.notificationType === 'staff-invitation' && m.to === adminEmail,
    );
    expect(staffMsg).toBeDefined();

    const requestedAdminMsgs = d.filter(
      (m) => m.notificationType === 'booking-requested-admin' && m.to === adminEmail,
    );
    expect(requestedAdminMsgs.length).toBeGreaterThanOrEqual(1);

    const requestedCustomerMsgs = d.filter(
      (m) => m.notificationType === 'booking-requested-customer' && m.to === customerEmail,
    );
    expect(requestedCustomerMsgs.length).toBeGreaterThanOrEqual(1);

    const infoReqMsg = d.find(
      (m) => m.notificationType === 'booking-info-requested-customer' && m.to === customerEmail,
    );
    expect(infoReqMsg).toBeDefined();

    const infoSubmitMsg = d.find(
      (m) => m.notificationType === 'booking-info-submitted-admin' && m.to === adminEmail,
    );
    expect(infoSubmitMsg).toBeDefined();

    const approvedMsgs = d.filter((m) => m.notificationType === 'booking-approved-customer');
    expect(approvedMsgs.map((m) => m.to)).toContain(customerEmail);

    const rejectedMsg = d.find(
      (m) => m.notificationType === 'booking-rejected-customer' && m.to === contactEmail,
    );
    expect(rejectedMsg).toBeDefined();

    const cancelledCustomerMsg = d.find(
      (m) => m.notificationType === 'booking-cancelled-customer' && m.to === customerEmail,
    );
    expect(cancelledCustomerMsg).toBeDefined();

    const cancelledAdminMsg = d.find(
      (m) => m.notificationType === 'booking-cancelled-admin' && m.to === adminEmail,
    );
    expect(cancelledAdminMsg).toBeDefined();

    const rescheduledCustomerMsg = d.find(
      (m) => m.notificationType === 'booking-rescheduled-customer' && m.to === booking3GuestEmail,
    );
    expect(rescheduledCustomerMsg).toBeDefined();

    const rescheduledAdminMsg = d.find(
      (m) => m.notificationType === 'booking-rescheduled-admin' && m.to === adminEmail,
    );
    expect(rescheduledAdminMsg).toBeDefined();

    const pointsMsg = d.find(
      (m) => m.notificationType === 'service-points-earned' && m.to === customerEmail,
    );
    expect(pointsMsg).toBeDefined();
  });

  it('ServicePointsEarned: is idempotent — replaying same event produces only one notification log', async () => {
    const event = new ServicePointsEarned(tenantId, uuidv7(), {
      customerId,
      bookingId: uuidv7(),
      totalPointsEarned: 5,
      earnedAt: new Date().toISOString(),
      lines: [
        {
          entryId: uuidv7(),
          serviceId,
          pointsEarned: 5,
          expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      currentBalance: 15,
    });

    await eventBus.publish(event);

    const logAfterFirst = await ds.getRepository(NotificationLogEntity).findOne({
      where: { tenantId, eventId: event.eventId, notificationType: 'service-points-earned' },
    });
    expect(logAfterFirst).not.toBeNull();

    // Second publish with same eventId — tryClaim finds the pair already claimed → skips.
    await eventBus.publish(event);

    const idempotencyLogs = await ds.getRepository(NotificationLogEntity).find({
      where: { tenantId, eventId: event.eventId, notificationType: 'service-points-earned' },
    });
    expect(idempotencyLogs).toHaveLength(1);
  });
});
