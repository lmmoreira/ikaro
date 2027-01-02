// @tier standard

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { IEventBus } from '../../../../shared/ports/event-bus.port';
import { TENANT_ACCESS_PORT } from '../../../../shared/ports/tenant-access.port';
import { TenantPurgeWarningEventBuilder } from '../../../../test/builders/billing';
import { InMemoryNotificationDispatcher } from '../../../../test/infrastructure/in-memory-notification-dispatcher';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { createNotificationIntegrationApp } from '../../../../test/utils/notification-integration-app';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { StaffEntity } from '../../../staff/infrastructure/entities/staff.entity';
import { NotificationTemplateKey } from '../../domain/notification-template-key.enum';
import { NotificationLogEntity } from '../entities/notification-log.entity';

const PLATFORM_KEY = 'purge-warning-test-key-xxxxxxxxxxxxxxxx';

interface ProvisionedTenant {
  tenantId: string;
  managerEmail: string;
}

// M27-S22 (UC-132): the seven-day warning reaches the manager through the real gate, handler, use
// case, platform template row and notification log; only the dispatcher, the bus and Billing's
// access answer are in memory.
describe('Tenant purge warning e-mail (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: IEventBus;
  let access: InMemoryTenantAccessPort;
  let dispatcher: InMemoryNotificationDispatcher;
  let tenantA: ProvisionedTenant;
  let tenantB: ProvisionedTenant;

  async function provisionTenant(label: string): Promise<ProvisionedTenant> {
    const stamp = `${label}-${Date.now()}`;
    const managerEmail = `manager-${stamp}@lavacar.com.br`;
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: `Purge Warning ${label}`,
        slug: `purge-warning-${stamp}`,
        adminEmail: managerEmail,
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
        timezone: 'America/Sao_Paulo',
      })
      .expect(201);
    return { tenantId: body.tenantId as string, managerEmail };
  }

  const logsFor = (tenantId: string, eventId: string): Promise<NotificationLogEntity[]> =>
    ds.getRepository(NotificationLogEntity).find({ where: { tenantId, eventId } });
  const warning = (tenantId: string) =>
    new TenantPurgeWarningEventBuilder().withTenantId(tenantId).withRecipientEmail(null).build();

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    process.env['JWT_SECRET'] = 'purge-warning-test-secret-32chars-xx';
    dispatcher = new InMemoryNotificationDispatcher();
    ({ app, ds, eventBus } = await createNotificationIntegrationApp({
      dispatcher,
      extraEntities: [StaffEntity],
      withRequestInterceptor: true,
    }));
    access = app.get<InMemoryTenantAccessPort>(TENANT_ACCESS_PORT);
    tenantA = await provisionTenant('a');
    tenantB = await provisionTenant('b');
  });

  afterAll(async () => {
    await app.close();
    delete process.env['PLATFORM_ADMIN_KEY'];
    delete process.env['JWT_SECRET'];
  });

  beforeEach(() => {
    access.reactivate(tenantA.tenantId);
    access.reactivate(tenantB.tenantId);
    dispatcher.clear();
  });

  it('a suspended tenant gets one warning to its managers and one SENT row carrying its own tenantId', async () => {
    access.seedSuspended(tenantA.tenantId);
    const event = warning(tenantA.tenantId);

    await eventBus.publish(event);

    const rows = await logsFor(tenantA.tenantId, event.eventId);
    expect(rows.map((r) => [r.notificationType, r.status, r.recipientEmail])).toEqual([
      [NotificationTemplateKey.TENANT_PURGE_WARNING, 'SENT', tenantA.managerEmail],
    ]);
    expect(dispatcher.dispatched.map((m) => m.to)).toEqual([tenantA.managerEmail]);
  });

  it('a warning delivered a second time is deduped by its eventId: no second row, no second e-mail', async () => {
    access.seedSuspended(tenantA.tenantId);
    const event = warning(tenantA.tenantId);

    await eventBus.publish(event);
    dispatcher.clear();
    await eventBus.publish(event);

    expect(await logsFor(tenantA.tenantId, event.eventId)).toHaveLength(1);
    expect(dispatcher.dispatched).toEqual([]);
  });

  it('a warning redelivered after the tenant was reactivated or paid sends nothing and writes no row', async () => {
    // Billing answers operational: the suspension was lifted after the mark.
    const event = warning(tenantA.tenantId);

    await eventBus.publish(event);

    expect(await logsFor(tenantA.tenantId, event.eventId)).toEqual([]);
    expect(dispatcher.dispatched).toEqual([]);
  });

  it('a warning delivered after a purge was requested is dropped by the gate: no row, no e-mail, no template read', async () => {
    access.seedPurging(tenantA.tenantId);
    const event = warning(tenantA.tenantId);

    await eventBus.publish(event);

    expect(await logsFor(tenantA.tenantId, event.eventId)).toEqual([]);
    expect(dispatcher.dispatched).toEqual([]);
  });

  it('a lookup that fails fails the delivery instead of sending (the gate fails closed)', async () => {
    access.getAccessError = new Error('billing unreachable');
    const event = warning(tenantA.tenantId);
    try {
      await eventBus.publish(event);
    } finally {
      access.getAccessError = null;
    }

    expect(dispatcher.dispatched).toEqual([]);
    expect(await logsFor(tenantA.tenantId, event.eventId)).toEqual([]);
  });

  it('warning tenant A never emails or logs for tenant B (tenant isolation)', async () => {
    access.seedSuspended(tenantA.tenantId);
    const event = warning(tenantA.tenantId);

    await eventBus.publish(event);

    expect(dispatcher.dispatched.map((m) => m.to)).not.toContain(tenantB.managerEmail);
    expect(await logsFor(tenantB.tenantId, event.eventId)).toEqual([]);
  });
});
