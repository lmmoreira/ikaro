// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { PURGE_BATCH_SIZE } from '../../../../shared/purge/tenant-purge-kit.constants';
import { TenantPurgeContextCompletedEventBuilder } from '../../../../test/builders/shared';
import { createNotificationIntegrationApp } from '../../../../test/utils/notification-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import {
  countNotificationRows,
  deleteNotificationTenantRows,
  deletePurgeRows,
  seedNotificationLogs,
  seedPurgeJob,
  snapshotSharedTemplates,
} from '../../../../test/utils/seed-notification-tenant';
import { InMemoryNotificationDispatcher } from '../../../../test/infrastructure/in-memory-notification-dispatcher';
import { NotificationTemplateKey } from '../../domain/notification-template-key.enum';
import {
  INotificationTemplateRepository,
  NOTIFICATION_TEMPLATE_REPOSITORY,
} from '../ports/notification-template-repository.port';
import {
  INotificationTenantEraser,
  NOTIFICATION_TENANT_ERASER,
} from '../ports/notification-tenant-eraser.port';
import { PurgeNotificationTenantDataUseCase } from './purge-notification-tenant-data.use-case';

const NOTHING_LEFT = { notification_logs: 0, notification_templates: 0 };
const LOCALE = 'pt-BR';

// The real use case over the real kit and the real `notification` schema: it proves the counts
// against the rows seeded, the batch loop past one batch, that another tenant is never touched and
// that the tenant-less templates (global defaults and platform-scoped Billing e-mails) survive.
describe('PurgeNotificationTenantDataUseCase (integration — real Postgres and purge kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: PurgeNotificationTenantDataUseCase;
  let eraser: INotificationTenantEraser;
  let templates: INotificationTemplateRepository;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createNotificationIntegrationApp({
      dispatcher: new InMemoryNotificationDispatcher(),
      withPurgeKit: true,
      useRealOutbox: true,
    }));
    useCase = app.get(PurgeNotificationTenantDataUseCase);
    eraser = app.get<INotificationTenantEraser>(NOTIFICATION_TENANT_ERASER);
    templates = app.get<INotificationTemplateRepository>(NOTIFICATION_TEMPLATE_REPOSITORY);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await deleteOutboxRows(ds, tenantIds);
    await deletePurgeRows(ds, tenantIds);
    await deleteNotificationTenantRows(ds, tenantIds);
    await app.close();
  });

  /** A tenant with `logs` logs and the copy of the global default templates a provisioned tenant has. */
  async function seedTenant(logs: number): Promise<{ tenantId: string; jobId: string }> {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await seedNotificationLogs(ds, tenantId, logs);
    await templates.copyGlobalDefaultsForTenant(tenantId, LOCALE);
    return { tenantId, jobId: await seedPurgeJob(ds, tenantId) };
  }

  const run = (tenantId: string, jobId: string) =>
    useCase.execute({
      tenantId,
      purgeJobId: jobId,
      correlationId: uuidv7(),
      reason: 'OPERATOR_REQUEST',
    });

  async function storedCounts(tenantId: string, jobId: string): Promise<Record<string, number>> {
    const rows = (await ds.query(
      `SELECT "result" FROM "shared"."tenant_purge_work"
        WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = 'NOTIFICATION'`,
      [tenantId, jobId],
    )) as Array<{ result: { counts: Record<string, number> } | null }>;
    return rows[0]?.result?.counts ?? {};
  }

  it('erases a tenant with one log and its template copy and counts both tables', async () => {
    const { tenantId, jobId } = await seedTenant(1);
    const before = await countNotificationRows(ds, tenantId);
    expect(before.notification_templates).toBeGreaterThan(0);

    const result = await run(tenantId, jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(await countNotificationRows(ds, tenantId)).toEqual(NOTHING_LEFT);
    expect(await storedCounts(tenantId, jobId)).toEqual({
      notification_logs: 1,
      notification_templates: before.notification_templates,
    });
  });

  it('erases more logs than one batch holds in several batches, keeps every tenant-less template unchanged and still usable', async () => {
    const seeded = PURGE_BATCH_SIZE * 2 + 100;
    const { tenantId, jobId } = await seedTenant(seeded);
    const before = await countNotificationRows(ds, tenantId);
    expect(before.notification_logs).toBe(seeded);
    // Both kinds of shared row exist before the run, so the comparison below is not vacuous.
    const sharedBefore = await snapshotSharedTemplates(ds);
    const platformKey = NotificationTemplateKey.CHARGE_PAID;
    const platformBefore = await templates.findPlatformTemplate(platformKey, LOCALE);
    const defaultsBefore = await templates.findAllDefaults();
    expect(sharedBefore.some((row) => row.trigger_event === platformKey)).toBe(true);
    expect(defaultsBefore.length).toBeGreaterThan(0);

    const result = await run(tenantId, jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(await countNotificationRows(ds, tenantId)).toEqual(NOTHING_LEFT);
    expect(await storedCounts(tenantId, jobId)).toEqual({
      notification_logs: seeded,
      notification_templates: before.notification_templates,
    });
    // Negative guarantee: the filter never reaches a NULL-tenant row (id, key, channel, locale,
    // subject and body are compared, not a count), and the real lookups still find them.
    expect(await snapshotSharedTemplates(ds)).toEqual(sharedBefore);
    expect((await templates.findPlatformTemplate(platformKey, LOCALE)).id).toBe(platformBefore.id);
    expect((await templates.findAllDefaults()).map((t) => t.id).sort()).toEqual(
      defaultsBefore.map((t) => t.id).sort(),
    );
  });

  it('replays the original result on a second delivery and deletes nothing more', async () => {
    const { tenantId, jobId } = await seedTenant(3);
    await run(tenantId, jobId);
    const original = await storedCounts(tenantId, jobId);
    // A row written after completion survives a redelivery: the replay never erases.
    await seedNotificationLogs(ds, tenantId, 1);

    const second = await run(tenantId, jobId);

    expect(second).toEqual({ status: 'REPLAYED' });
    expect(await storedCounts(tenantId, jobId)).toEqual(original);
    expect((await countNotificationRows(ds, tenantId)).notification_logs).toBe(1);
  });

  it("leaves another tenant's logs and templates intact when this tenant is purged", async () => {
    const a = await seedTenant(4);
    const b = await seedTenant(6);
    const beforeB = await countNotificationRows(ds, b.tenantId);
    expect(beforeB.notification_logs).toBe(6);
    expect(beforeB.notification_templates).toBeGreaterThan(0);

    await run(a.tenantId, a.jobId);

    expect(await countNotificationRows(ds, a.tenantId)).toEqual(NOTHING_LEFT);
    expect(await countNotificationRows(ds, b.tenantId)).toEqual(beforeB);
  });

  it("creates no business event and touches no other tenant's outbox rows", async () => {
    const a = await seedTenant(2);
    const b = await seedTenant(1);
    // Tenant B has an outbox row of its own, so the preservation check compares something.
    await app
      .get<ITransactionManager>(TRANSACTION_MANAGER)
      .run(() =>
        app
          .get<IOutboxPublisher>(OUTBOX_PUBLISHER)
          .publish(new TenantPurgeContextCompletedEventBuilder().withTenantId(b.tenantId).build()),
      );
    const beforeB = await findOutboxRows(ds, { tenantIds: [b.tenantId] });
    expect(beforeB).toHaveLength(1);

    await run(a.tenantId, a.jobId);

    const rowsA = await findOutboxRows(ds, { tenantIds: [a.tenantId] });
    expect(rowsA.map((row) => row.eventName)).toEqual(['TenantPurgeContextCompleted']);
    expect(rowsA[0].payload.data).toMatchObject({
      participant: 'NOTIFICATION',
      purgeJobId: a.jobId,
    });
    expect(await findOutboxRows(ds, { tenantIds: [b.tenantId] })).toEqual(beforeB);
  });

  it('resumes after a failure that followed committed batches and completes with consistent counts', async () => {
    const logs = PURGE_BATCH_SIZE * 2 + 50;
    const { tenantId, jobId } = await seedTenant(logs);
    const templateRows = (await countNotificationRows(ds, tenantId)).notification_templates;
    const delegate = eraser.deleteBatch.bind(eraser);
    let logBatches = 0;
    const boom = new Error('connection reset');
    jest.spyOn(eraser, 'deleteBatch').mockImplementation(async (id, table, limit) => {
      if (table === 'notification_logs' && ++logBatches === 3) throw boom;
      return delegate(id, table, limit);
    });

    await expect(run(tenantId, jobId)).rejects.toBe(boom);

    // Two batches of logs committed before the failure; the rest is still there.
    expect((await countNotificationRows(ds, tenantId)).notification_logs).toBe(
      logs - PURGE_BATCH_SIZE * 2,
    );

    jest.restoreAllMocks();
    const second = await run(tenantId, jobId);

    expect(second).toEqual({ status: 'COMPLETED' });
    expect(await countNotificationRows(ds, tenantId)).toEqual(NOTHING_LEFT);
    expect(await storedCounts(tenantId, jobId)).toEqual({
      notification_logs: logs,
      notification_templates: templateRows,
    });
  });
});
