import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { OutboxEventEntity } from '../../../../shared/infrastructure/outbox/outbox-event.entity';
import { InMemoryNotificationDispatcher } from '../../../../test/infrastructure/in-memory-notification-dispatcher';
import { createNotificationIntegrationApp } from '../../../../test/utils/notification-integration-app';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { ResourceEntity } from '../../../booking/infrastructure/entities/resource.entity';
import {
  NOTIFICATION_PLATFORM_PORT,
  INotificationPlatformPort,
} from '../../../notification/application/ports/notification-platform.port';
import {
  INotificationTemplateRepository,
  NOTIFICATION_TEMPLATE_REPOSITORY,
} from '../../../notification/application/ports/notification-template-repository.port';
import { SeedDefaultTemplatesUseCase } from '../../../notification/application/use-cases/seed-default-templates/seed-default-templates.use-case';
import { NotificationTemplateKey } from '../../../notification/domain/notification-template-key.enum';
import { NotificationLogEntity } from '../../../notification/infrastructure/entities/notification-log.entity';
import { NotificationTemplateEntity } from '../../../notification/infrastructure/entities/notification-template.entity';
import { StaffEntity } from '../../infrastructure/entities/staff.entity';

const PLATFORM_KEY = 'resend-first-manager-key-xxxxxxxxxxxxxx';
const MANAGER_EMAIL = 'dona@lavacar.com.br';

interface ProvisionedTenant {
  tenantId: string;
  name: string;
  staffId: string;
}

// UC-127 A10, through the production pipeline: the resend route → ResendFirstManagerInvitationUseCase
// → the real `shared.outbox` (the repository drains the event in the use case's transaction) → the
// relay's inline delivery → the Notification handler → the in-memory dispatcher. The harness runs
// the real outbox on purpose: the default one bypasses the table, and "the event is persisted by
// the same transaction" is exactly what this story promises.
describe('Story: the first manager invitation can be sent again (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let dispatcher: InMemoryNotificationDispatcher;
  let tenantA: ProvisionedTenant;
  let tenantB: ProvisionedTenant;
  // While true the template seeding that reacts to TenantProvisioned does nothing, so a tenant can be
  // provisioned with no STAFF_INVITATION template: the race the resend recovers from.
  let seedingPaused = false;

  async function provisionTenant(label: string): Promise<ProvisionedTenant> {
    const stamp = `${label}-${Date.now()}`;
    const name = `Resend ${label}`;
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name,
        slug: `resend-first-${stamp}`,
        adminEmail: MANAGER_EMAIL,
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
        timezone: 'America/Sao_Paulo',
      })
      .expect(201);
    const tenantId = body.tenantId as string;
    const manager = await ds
      .getRepository(StaffEntity)
      .findOneOrFail({ where: { tenantId, role: 'MANAGER' } });
    return { tenantId, name, staffId: manager.id };
  }

  const resend = (tenantId: string, email = MANAGER_EMAIL) =>
    request(app.getHttpServer())
      .post('/internal/staff/resend-first-manager-invitation')
      .set('X-Correlation-ID', uuidv7())
      .send({ tenantId, email });

  const invitationRows = async (tenant: ProvisionedTenant): Promise<OutboxEventEntity[]> => {
    const rows = await ds
      .getRepository(OutboxEventEntity)
      .find({ where: { tenantId: tenant.tenantId, eventName: 'StaffInvited' } });
    return rows.filter((row) => JSON.stringify(row.payload).includes(tenant.staffId));
  };

  const logCount = (tenantId: string): Promise<number> =>
    ds.getRepository(NotificationLogEntity).count({ where: { tenantId } });

  const invitationTemplates = (tenantId: string) =>
    ds.getRepository(NotificationTemplateEntity).find({
      where: { tenantId, triggerEvent: NotificationTemplateKey.STAFF_INVITATION },
    });

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    process.env['JWT_SECRET'] = 'resend-first-manager-secret-32-chars-x';

    dispatcher = new InMemoryNotificationDispatcher();
    ({ app, ds } = await createNotificationIntegrationApp({
      dispatcher,
      // Provisioning also drives Booking's TenantProvisioned handler, which reads booking.resources.
      extraEntities: [ResourceEntity],
      configure: (builder) =>
        builder.overrideProvider(SeedDefaultTemplatesUseCase).useFactory({
          factory: (
            templateRepo: INotificationTemplateRepository,
            platformPort: INotificationPlatformPort,
          ) => {
            const real = new SeedDefaultTemplatesUseCase(templateRepo, platformPort);
            return {
              execute: (input: { tenantId: string }) =>
                seedingPaused ? Promise.resolve({ seeded: 0 }) : real.execute(input),
            };
          },
          inject: [NOTIFICATION_TEMPLATE_REPOSITORY, NOTIFICATION_PLATFORM_PORT],
        }),
      withRequestInterceptor: true,
      useRealOutbox: true,
    }));

    // The same email is the pending first manager of both tenants.
    tenantA = await provisionTenant('alpha');
    tenantB = await provisionTenant('beta');
  });

  afterAll(async () => {
    await app.close();
    delete process.env['PLATFORM_ADMIN_KEY'];
    delete process.env['JWT_SECRET'];
  });

  beforeEach(() => {
    dispatcher.clear();
  });

  it('sends exactly one more invitation email, and persists exactly one StaffInvited with the transaction', async () => {
    const rowsBefore = await invitationRows(tenantA);
    expect(rowsBefore.length).toBeGreaterThanOrEqual(1); // the provisioning invitation

    const { body } = await resend(tenantA.tenantId).expect(200);

    expect(body).toEqual({ sent: true, ready: true });
    const mails = dispatcher.dispatched.filter((m) => m.notificationType === 'staff-invitation');
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(MANAGER_EMAIL);
    expect(mails[0].tenantId).toBe(tenantA.tenantId);
    expect(mails[0].body).toContain(tenantA.name);
    const rowsAfter = await invitationRows(tenantA);
    expect(rowsAfter).toHaveLength(rowsBefore.length + 1);
    expect(rowsAfter.every((row) => row.publishedAt !== null)).toBe(true);
  });

  it('never touches the first manager row: name stays null, role and inviter unchanged', async () => {
    const before = await ds.getRepository(StaffEntity).findOneByOrFail({ id: tenantA.staffId });

    await resend(tenantA.tenantId).expect(200);

    const after = await ds.getRepository(StaffEntity).findOneByOrFail({ id: tenantA.staffId });
    expect(after.name).toBeNull();
    expect(after.googleOAuthId).toBeNull();
    expect(after.role).toBe(before.role);
    expect(after.invitedBy).toBe(before.invitedBy);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('is the recovery for a first email dropped at provisioning: no template then, no mail; once seeded, a resend sends exactly one', async () => {
    // The tenant is provisioned while seeding is paused, so the provisioning StaffInvited reaches a
    // Notification that has no STAFF_INVITATION template yet and skips it ("No template found").
    seedingPaused = true;
    let dropped!: ProvisionedTenant;
    try {
      dropped = await provisionTenant('dropped');
    } finally {
      seedingPaused = false;
    }
    expect(await invitationTemplates(dropped.tenantId)).toHaveLength(0);
    expect(dispatcher.dispatched.filter((m) => m.tenantId === dropped.tenantId)).toHaveLength(0);
    expect(await logCount(dropped.tenantId)).toBe(0);

    // The seed catches up, then the visitor asks for the email again.
    await app.get(SeedDefaultTemplatesUseCase).execute({ tenantId: dropped.tenantId });
    expect((await invitationTemplates(dropped.tenantId)).length).toBeGreaterThan(0);
    const recovered = await resend(dropped.tenantId).expect(200);

    expect(recovered.body).toEqual({ sent: true, ready: true });
    const mails = dispatcher.dispatched.filter(
      (m) => m.tenantId === dropped.tenantId && m.notificationType === 'staff-invitation',
    );
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(MANAGER_EMAIL);
    expect(await logCount(dropped.tenantId)).toBe(1);
  });

  it('answers { sent: false, ready: true } and sends nothing once the manager linked their Google account', async () => {
    const linkedTenant = await provisionTenant('linked');
    await request(app.getHttpServer())
      .post(`/internal/staff/${linkedTenant.staffId}/link-google`)
      .send({
        tenantId: linkedTenant.tenantId,
        googleOAuthId: `google-sub-${uuidv7()}`,
        email: MANAGER_EMAIL,
        name: 'Dona Silva',
      })
      .expect(200);
    dispatcher.clear();
    const rowsBefore = await invitationRows(linkedTenant);

    const { body } = await resend(linkedTenant.tenantId).expect(200);

    expect(body).toEqual({ sent: false, ready: true });
    expect(dispatcher.dispatched).toHaveLength(0);
    expect(await invitationRows(linkedTenant)).toHaveLength(rowsBefore.length);
    const row = await ds.getRepository(StaffEntity).findOneByOrFail({ id: linkedTenant.staffId });
    expect(row.name).toBe('Dona Silva');
  });

  it('answers { sent: false, ready: false } for a tenant with no such manager, and sends nothing', async () => {
    const unknownTenantId = uuidv7();

    const { body } = await resend(unknownTenantId).expect(200);

    expect(body).toEqual({ sent: false, ready: false });
    expect(dispatcher.dispatched).toHaveLength(0);
    expect(
      await ds.getRepository(OutboxEventEntity).count({ where: { tenantId: unknownTenantId } }),
    ).toBe(0);
  });

  it('tenant isolation: a resend for tenant A never sends or persists anything for tenant B, which has the same pending email', async () => {
    const rowsB = await invitationRows(tenantB);
    const logsB = await logCount(tenantB.tenantId);

    await resend(tenantA.tenantId).expect(200);

    expect(dispatcher.dispatched.every((m) => m.tenantId === tenantA.tenantId)).toBe(true);
    expect(dispatcher.dispatched).toHaveLength(1);
    expect(await invitationRows(tenantB)).toHaveLength(rowsB.length);
    expect(await logCount(tenantB.tenantId)).toBe(logsB);
  });
});
