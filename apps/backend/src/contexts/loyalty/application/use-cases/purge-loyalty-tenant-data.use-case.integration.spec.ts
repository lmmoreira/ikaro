// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { PURGE_BATCH_SIZE } from '../../../../shared/purge/tenant-purge-kit.constants';
import { classifyPurgeError } from '../../../../shared/purge/tenant-purge-error-classifier';
import { TenantPurgeContextCompletedEventBuilder } from '../../../../test/builders/shared';
import { createLoyaltyIntegrationApp } from '../../../../test/utils/loyalty-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import {
  countLoyalty,
  deleteLoyaltyTenantRows,
  deletePurgeRows,
  deleteSweepState,
  insertExpiryLogRow,
  readSweepState,
  seedLoyalty,
  seedPurgeJob,
  seedSweepState,
  type SeedLoyaltyOptions,
} from '../../../../test/utils/seed-loyalty-tenant';
import { LOYALTY_TENANT_ERASER, ILoyaltyTenantEraser } from '../ports/loyalty-tenant-eraser.port';
import { PurgeLoyaltyTenantDataUseCase } from './purge-loyalty-tenant-data.use-case';

const SWEEP_JOB = 'spec-m27-s09-sweep';
const REFERENCE_SCHEMA = 'zz_m27_s09_spec';

// The real use case over the real kit and the real `loyalty` schema: it proves the counts against
// the rows seeded, the batch loop past one batch, the expiry log reached through its entries, the
// late-log-row race on the real foreign key, and that another tenant is never touched.
describe('PurgeLoyaltyTenantDataUseCase (integration — real Postgres and purge kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: PurgeLoyaltyTenantDataUseCase;
  let eraser: ILoyaltyTenantEraser;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createLoyaltyIntegrationApp({ withPurgeKit: true, useRealOutbox: true }));
    useCase = app.get(PurgeLoyaltyTenantDataUseCase);
    eraser = app.get<ILoyaltyTenantEraser>(LOYALTY_TENANT_ERASER);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await ds.query(`DROP SCHEMA IF EXISTS "${REFERENCE_SCHEMA}" CASCADE`);
    await deleteSweepState(ds, SWEEP_JOB);
    await deleteOutboxRows(ds, tenantIds);
    await deletePurgeRows(ds, tenantIds);
    await deleteLoyaltyTenantRows(ds, tenantIds);
    await app.close();
  });

  async function seedTenant(
    options: SeedLoyaltyOptions,
  ): Promise<{ tenantId: string; jobId: string; entryIds: string[] }> {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    const entryIds = await seedLoyalty(ds, tenantId, options);
    return { tenantId, jobId: await seedPurgeJob(ds, tenantId), entryIds };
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
        WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = 'LOYALTY'`,
      [tenantId, jobId],
    )) as Array<{ result: { counts: Record<string, number> } | null }>;
    return rows[0]?.result?.counts ?? {};
  }

  const NOTHING_LEFT = {
    balance_expiry_log: 0,
    loyalty_redemptions: 0,
    loyalty_entries: 0,
    loyalty_balances: 0,
  };

  it('erases more entries than one batch holds, with their expiry logs, redemptions and balances, and reports the exact counts', async () => {
    const entries = PURGE_BATCH_SIZE * 2 + 100;
    const expiryLogs = PURGE_BATCH_SIZE + 100;
    const { tenantId, jobId } = await seedTenant({
      entries,
      expiryLogs,
      redemptions: PURGE_BATCH_SIZE + 3,
      balances: 7,
    });

    const result = await run(tenantId, jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(await countLoyalty(ds, tenantId)).toEqual(NOTHING_LEFT);
    expect(await storedCounts(tenantId, jobId)).toEqual({
      balance_expiry_log: expiryLogs,
      loyalty_redemptions: PURGE_BATCH_SIZE + 3,
      loyalty_entries: entries,
      loyalty_balances: 7,
    });
  });

  it('leaves the global expiry sweep state untouched', async () => {
    await seedSweepState(ds, SWEEP_JOB);
    const before = await readSweepState(ds, SWEEP_JOB);
    expect(before).not.toBeNull();
    const { tenantId, jobId } = await seedTenant({ entries: 3, expiryLogs: 3, balances: 1 });

    await run(tenantId, jobId);

    expect(await readSweepState(ds, SWEEP_JOB)).toEqual(before);
  });

  it('replays the original result on a second delivery and deletes nothing more', async () => {
    const { tenantId, jobId } = await seedTenant({ entries: 3, expiryLogs: 1, balances: 1 });
    await run(tenantId, jobId);
    const original = await storedCounts(tenantId, jobId);
    // A row written after completion survives a redelivery: the replay never erases.
    await seedLoyalty(ds, tenantId, { entries: 0, balances: 1 });

    const second = await run(tenantId, jobId);

    expect(second).toEqual({ status: 'REPLAYED' });
    expect(await storedCounts(tenantId, jobId)).toEqual(original);
    expect((await countLoyalty(ds, tenantId)).loyalty_balances).toBe(1);
  });

  it("creates no business event and touches no other tenant's outbox rows", async () => {
    const a = await seedTenant({ entries: 2, expiryLogs: 2, redemptions: 1, balances: 1 });
    const b = await seedTenant({ entries: 1 });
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
    // No PointsExpired, no LoyaltyRedeemed, no notification: only the kit's completion.
    expect(rowsA.map((row) => row.eventName)).toEqual(['TenantPurgeContextCompleted']);
    expect(rowsA[0].payload.data).toMatchObject({ participant: 'LOYALTY', purgeJobId: a.jobId });
    expect(await findOutboxRows(ds, { tenantIds: [b.tenantId] })).toEqual(beforeB);
  });

  it("leaves another tenant's entries, expiry logs, redemptions and balances intact", async () => {
    const a = await seedTenant({ entries: 5, expiryLogs: 5, redemptions: 3, balances: 2 });
    const b = await seedTenant({ entries: 4, expiryLogs: 4, redemptions: 2, balances: 3 });

    await run(a.tenantId, a.jobId);

    expect(await countLoyalty(ds, a.tenantId)).toEqual(NOTHING_LEFT);
    // B's log rows are reached through B's entries, the same join the purge of A used.
    expect(await countLoyalty(ds, b.tenantId)).toEqual({
      balance_expiry_log: 4,
      loyalty_redemptions: 2,
      loyalty_entries: 4,
      loyalty_balances: 3,
    });
  });

  describe('a late expiry-log row on the real foreign key', () => {
    it('ends with zero rows when an overlapping expiry run writes a log row after the log was emptied', async () => {
      const { tenantId, jobId, entryIds } = await seedTenant({
        entries: 6,
        expiryLogs: 3,
        redemptions: 1,
        balances: 1,
      });
      const delegate = eraser.deleteBatch.bind(eraser);
      let injected = false;
      jest.spyOn(eraser, 'deleteBatch').mockImplementation(async (id, table, limit) => {
        if (!injected && table === 'loyalty_entries') {
          injected = true;
          // What the sweep does: one more log row for an entry of the tenant, committed on its own.
          await insertExpiryLogRow(ds, entryIds[5]);
        }
        return delegate(id, table, limit);
      });

      const result = await run(tenantId, jobId);

      expect(result).toEqual({ status: 'COMPLETED' });
      expect(injected).toBe(true);
      expect(await countLoyalty(ds, tenantId)).toEqual(NOTHING_LEFT);
      // The failed entries batch rolled back with its progress, so the counts equal what was deleted.
      expect(await storedCounts(tenantId, jobId)).toEqual({
        balance_expiry_log: 4,
        loyalty_redemptions: 1,
        loyalty_entries: 6,
        loyalty_balances: 1,
      });
    });

    it('recovers when an expiry run holds an uncommitted log row while the purge deletes the entry', async () => {
      const { tenantId, jobId, entryIds } = await seedTenant({
        entries: 4,
        expiryLogs: 1,
        redemptions: 1,
        balances: 1,
      });
      const other = await seedTenant({ entries: 2, expiryLogs: 2, balances: 1 });
      const expiryRun = ds.createQueryRunner();
      await expiryRun.connect();
      await expiryRun.startTransaction();
      let purge: Promise<unknown> | undefined;
      try {
        // The expiry run's insert takes a key-share lock on the entry, uncommitted.
        await expiryRun.query(
          `INSERT INTO "loyalty"."balance_expiry_log" ("entry_id") VALUES ($1)`,
          [entryIds[3]],
        );
        purge = run(tenantId, jobId);
        // The purge's entry delete queues behind that lock: wait until the database says so.
        const deadline = Date.now() + 10_000;
        let blocked = false;
        while (!blocked && Date.now() < deadline) {
          const rows = (await ds.query(
            `SELECT 1 FROM pg_stat_activity
              WHERE wait_event_type = 'Lock' AND query ILIKE '%loyalty_entries%' AND query ILIKE '%DELETE%'`,
          )) as unknown[];
          blocked = rows.length > 0;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 25));
        }
        expect(blocked).toBe(true);
      } finally {
        await expiryRun.commitTransaction();
        await expiryRun.release();
      }

      expect(await purge).toEqual({ status: 'COMPLETED' });
      expect(await countLoyalty(ds, tenantId)).toEqual(NOTHING_LEFT);
      expect(await storedCounts(tenantId, jobId)).toEqual({
        balance_expiry_log: 2,
        loyalty_redemptions: 1,
        loyalty_entries: 4,
        loyalty_balances: 1,
      });
      expect(await countLoyalty(ds, other.tenantId)).toEqual({
        balance_expiry_log: 2,
        loyalty_redemptions: 0,
        loyalty_entries: 2,
        loyalty_balances: 1,
      });
    });

    it('does not retry a foreign key of another constraint: the real database error stays permanent', async () => {
      const { tenantId, jobId, entryIds } = await seedTenant({ entries: 2, balances: 1 });
      // A key of a table that is not Loyalty's, in a schema of its own, referencing an entry.
      await ds.query(`CREATE SCHEMA IF NOT EXISTS "${REFERENCE_SCHEMA}"`);
      await ds.query(
        `CREATE TABLE "${REFERENCE_SCHEMA}"."ref" (
           "entry_id" uuid NOT NULL,
           CONSTRAINT "FK_zz_m27_s09_spec_ref_entry"
             FOREIGN KEY ("entry_id") REFERENCES "loyalty"."loyalty_entries" ("id"))`,
      );
      await ds.query(`INSERT INTO "${REFERENCE_SCHEMA}"."ref" ("entry_id") VALUES ($1)`, [
        entryIds[0],
      ]);
      const deleteBatch = jest.spyOn(eraser, 'deleteBatch');

      try {
        const failure = await run(tenantId, jobId).catch((error: unknown) => error);

        expect(classifyPurgeError(failure)).toEqual({
          kind: 'PERMANENT',
          code: 'FK_VIOLATION',
          constraint: 'FK_zz_m27_s09_spec_ref_entry',
        });
        const entryBatches = deleteBatch.mock.calls.filter(
          ([, table]) => table === 'loyalty_entries',
        );
        expect(entryBatches).toHaveLength(1);
      } finally {
        await ds.query(`DROP SCHEMA IF EXISTS "${REFERENCE_SCHEMA}" CASCADE`);
      }
    });
  });

  it('resumes after a failure that followed committed batches and completes with consistent counts', async () => {
    const entries = PURGE_BATCH_SIZE * 2 + 50;
    const { tenantId, jobId } = await seedTenant({ entries, expiryLogs: 10, balances: 2 });
    const delegate = eraser.deleteBatch.bind(eraser);
    let entryBatches = 0;
    const boom = new Error('connection reset');
    jest.spyOn(eraser, 'deleteBatch').mockImplementation(async (id, table, limit) => {
      if (table === 'loyalty_entries' && ++entryBatches === 3) throw boom;
      return delegate(id, table, limit);
    });

    await expect(run(tenantId, jobId)).rejects.toBe(boom);

    // Two batches of entries committed before the failure; the rest is still there.
    expect((await countLoyalty(ds, tenantId)).loyalty_entries).toBe(entries - PURGE_BATCH_SIZE * 2);

    jest.restoreAllMocks();
    const second = await run(tenantId, jobId);

    expect(second).toEqual({ status: 'COMPLETED' });
    expect(await countLoyalty(ds, tenantId)).toEqual(NOTHING_LEFT);
    expect(await storedCounts(tenantId, jobId)).toEqual({
      balance_expiry_log: 10,
      loyalty_redemptions: 0,
      loyalty_entries: entries,
      loyalty_balances: 2,
    });
  });
});
