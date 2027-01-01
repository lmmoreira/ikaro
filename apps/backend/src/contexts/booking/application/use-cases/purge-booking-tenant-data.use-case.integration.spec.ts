// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import {
  countBookingRows,
  deleteBookingTenantRows,
  multiplyBookingRows,
  seedBookingTenant,
} from '../../../../test/utils/seed-booking-tenant';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { TenantPurgeContextCompletedEventBuilder } from '../../../../test/builders/shared';
import { PURGE_BATCH_SIZE } from '../../../../shared/purge/tenant-purge-kit.constants';
import { BOOKING_PURGE_TABLES } from '../../domain/booking-purge-tables';
import { PurgeBookingTenantDataUseCase } from './purge-booking-tenant-data.use-case';

// The real use case over the real kit and the real `booking` schema: it proves the order against
// the foreign keys, the counts against the rows seeded, and that another tenant is never touched.
describe('PurgeBookingTenantDataUseCase (integration — real Postgres and purge kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: PurgeBookingTenantDataUseCase;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createBookingIntegrationApp({ withPurgeKit: true, useRealOutbox: true }));
    useCase = app.get(PurgeBookingTenantDataUseCase);
  });

  afterAll(async () => {
    await deleteOutboxRows(ds, tenantIds);
    await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(
      `DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenantIds],
    );
    await deleteBookingTenantRows(ds, tenantIds);
    await app.close();
  });

  async function seedTenant(): Promise<{ tenantId: string; jobId: string }> {
    const tenantId = await seedBookingTenant(ds);
    tenantIds.push(tenantId);
    const jobId = uuidv7();
    await ds.query(
      `INSERT INTO "billing"."tenant_purge_jobs" ("id", "tenant_id", "reason", "status", "requested_at")
       VALUES ($1, $2, 'OPERATOR_REQUEST', 'IN_PROGRESS', now())`,
      [jobId, tenantId],
    );
    return { tenantId, jobId };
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
        WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = 'BOOKING'`,
      [tenantId, jobId],
    )) as Array<{ result: { counts: Record<string, number> } | null }>;
    return rows[0]?.result?.counts ?? {};
  }

  it('erases a fully seeded tenant without a foreign-key error and counts every table', async () => {
    const { tenantId, jobId } = await seedTenant();
    const seeded = await countBookingRows(ds, tenantId);
    for (const table of BOOKING_PURGE_TABLES) {
      expect({ table, rows: seeded[table] }).toEqual({ table, rows: expect.any(Number) });
      expect(seeded[table]).toBeGreaterThan(0);
    }

    const result = await run(tenantId, jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    const left = await countBookingRows(ds, tenantId);
    for (const table of BOOKING_PURGE_TABLES)
      expect({ table, rows: left[table] }).toEqual({ table, rows: 0 });
    expect(await storedCounts(tenantId, jobId)).toEqual(seeded);
  });

  it('erases a table larger than one batch and reports the exact count', async () => {
    const { tenantId, jobId } = await seedTenant();
    await multiplyBookingRows(ds, tenantId, 'booking_status_transitions', PURGE_BATCH_SIZE + 100);
    const transitions = (await countBookingRows(ds, tenantId)).booking_status_transitions;
    expect(transitions).toBeGreaterThan(PURGE_BATCH_SIZE);

    const result = await run(tenantId, jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    expect((await countBookingRows(ds, tenantId)).booking_status_transitions).toBe(0);
    expect((await storedCounts(tenantId, jobId)).booking_status_transitions).toBe(transitions);
  });

  it("leaves another tenant's rows untouched in every table, FK chains included", async () => {
    const a = await seedTenant();
    const b = await seedTenant();
    const beforeB = await countBookingRows(ds, b.tenantId);

    await run(a.tenantId, a.jobId);

    expect(await countBookingRows(ds, b.tenantId)).toEqual(beforeB);
    expect(Object.values(await countBookingRows(ds, a.tenantId)).every((rows) => rows === 0)).toBe(
      true,
    );
  });

  it('replays the original result on a second delivery and deletes nothing more', async () => {
    const { tenantId, jobId } = await seedTenant();
    await run(tenantId, jobId);
    const original = await storedCounts(tenantId, jobId);
    // A row written after completion survives a redelivery: the replay never erases.
    await seedBookingTenant(ds, tenantId);

    const second = await run(tenantId, jobId);

    expect(second).toEqual({ status: 'REPLAYED' });
    expect(await storedCounts(tenantId, jobId)).toEqual(original);
    expect((await countBookingRows(ds, tenantId)).bookings).toBeGreaterThan(0);
  });

  it("creates no business event and touches no other tenant's outbox rows", async () => {
    const a = await seedTenant();
    const b = await seedTenant();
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
    expect(rowsA[0].payload.data).toMatchObject({ participant: 'BOOKING', purgeJobId: a.jobId });
    expect(await findOutboxRows(ds, { tenantIds: [b.tenantId] })).toEqual(beforeB);
  });
});
