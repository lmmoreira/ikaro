// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { waitForParkedBehind } from '../../../../test/utils/booking-lock-race-world';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  deleteBillingTenantRows,
  seedBillingTenant,
  snapshotBillingTenant,
} from '../../../../test/utils/seed-billing-tenant';
import {
  BILLING_TENANT_ERASER,
  IBillingTenantEraser,
} from '../../application/ports/billing-tenant-eraser.port';
import { BILLING_PURGE_TABLES } from '../../domain/billing-purge-tables';

/** Billing tables the purge keeps whole: fiscal facts, opaque-id evidence and the purge's own records. */
const KEPT_TABLES = [
  'subscriptions',
  'subscription_items',
  'provider_events',
  'charge_lines',
  'tenant_purge_jobs',
  'tenant_purge_steps',
] as const;

/** Billing tables with no tenant: the price list and the provider health rows. */
const GLOBAL_TABLES = ['feature_prices', 'feature_price_versions', 'provider_health'] as const;

describe('TypeOrmBillingTenantEraserRepository (integration — real Postgres)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eraser: IBillingTenantEraser;
  let txManager: ITransactionManager;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({ withBillingPurge: true }));
    eraser = app.get<IBillingTenantEraser>(BILLING_TENANT_ERASER);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
  });

  afterAll(async () => {
    try {
      await deleteBillingTenantRows(ds, tenantIds);
    } finally {
      await app.close();
    }
  });

  const seed = async (extraCharges = 0) => {
    const seeded = await seedBillingTenant(ds, { extraCharges });
    tenantIds.push(seeded.tenantId);
    return seeded;
  };

  // A concurrent transaction on its own connection: the test holds locks on it, then commits.
  const openHolder = async (): Promise<{ runner: QueryRunner; pid: number }> => {
    const runner = ds.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    const [{ pid }] = (await runner.query('SELECT pg_backend_pid() AS pid')) as { pid: number }[];
    return { runner, pid: Number(pid) };
  };

  // Always runs in a `finally`: a failed assertion must not leave the holder's locks in place.
  const closeHolder = async (runner: QueryRunner): Promise<void> => {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
  };

  const batch = (tenantId: string, table: (typeof BILLING_PURGE_TABLES)[number], limit: number) =>
    txManager.run(() => eraser.eraseBatch(tenantId, table, limit));

  describe('the target list against the live schema', () => {
    const tablesWith = async (column: string): Promise<string[]> =>
      (
        (await ds.query(
          `SELECT t."table_name" AS "name"
             FROM "information_schema"."tables" t
             JOIN "information_schema"."columns" c
               ON c."table_schema" = t."table_schema" AND c."table_name" = t."table_name"
            WHERE t."table_schema" = 'billing' AND t."table_type" = 'BASE TABLE'
              AND c."column_name" = $1`,
          [column],
        )) as Array<{ name: string }>
      ).map((row) => row.name);

    it('decides every billing table that has a tenant_id: erased or anonymised, or explicitly kept', async () => {
      const withTenant = await tablesWith('tenant_id');
      const decided: string[] = [...BILLING_PURGE_TABLES, ...KEPT_TABLES];

      expect(withTenant.filter((name) => !decided.includes(name))).toEqual([]);
      expect(decided.filter((name) => !withTenant.includes(name))).toEqual([]);
    });

    it('keeps the global tables out of the purge: they have no tenant_id column', async () => {
      const withTenant = await tablesWith('tenant_id');

      expect(GLOBAL_TABLES.filter((name) => withTenant.includes(name))).toEqual([]);
    });

    it('has no trigger or rewrite rule on a billing table that could block or divert the change', async () => {
      const triggers = (await ds.query(
        `SELECT c.relname AS "table", t.tgname AS "name"
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'billing' AND NOT t.tgisinternal`,
      )) as Array<{ table: string; name: string }>;
      const rules = (await ds.query(
        `SELECT tablename AS "table", rulename AS "name" FROM pg_rules WHERE schemaname = 'billing'`,
      )) as Array<{ table: string; name: string }>;

      expect({ triggers, rules }).toEqual({ triggers: [], rules: [] });
    });
  });

  describe('batching', () => {
    it('finishes a target with a limit of 1 and reports an empty batch once nothing is left', async () => {
      const { tenantId } = await seed(1);

      const counts: number[] = [];
      for (let call = 0; call < 5; call++) counts.push(await batch(tenantId, 'charges', 1));

      expect(counts).toEqual([1, 1, 1, 0, 0]);
      expect(await eraser.hasPendingWork(tenantId, 'charges')).toBe(false);
    });

    it('finishes a target in one batch when the limit is larger than the table', async () => {
      const { tenantId } = await seed(1);

      expect(await batch(tenantId, 'charges', 100_000)).toBe(3);
      expect(await batch(tenantId, 'charges', 100_000)).toBe(0);
    });

    it('does not select a row it already processed, so a rerun changes nothing', async () => {
      const { tenantId } = await seed();

      for (const table of BILLING_PURGE_TABLES) await batch(tenantId, table, 500);
      for (const table of BILLING_PURGE_TABLES) {
        expect(await batch(tenantId, table, 500)).toBe(0);
        expect(await eraser.hasPendingWork(tenantId, table)).toBe(false);
      }
    });
  });

  describe('what each target does to a row', () => {
    it('keeps the DELETE_TENANT row as exactly the fixed reason code and blanks the others', async () => {
      const { tenantId, auditIds } = await seed();

      expect(await batch(tenantId, 'operator_audit', 500)).toBe(2);

      const audit = (await snapshotBillingTenant(ds, tenantId)).audit;
      const byId = new Map(audit.map((row) => [row['id'], row['payload']]));
      expect(byId.get(auditIds.deleteTenant)).toEqual({ reason: 'OPERATOR_REQUEST' });
      expect(byId.get(auditIds.grace)).toEqual({});
      expect(byId.get(auditIds.retry)).toEqual({});
    });

    it('bumps the version of a scrubbed charge so a stale optimistic save fails', async () => {
      const { tenantId } = await seed();
      const before = (await snapshotBillingTenant(ds, tenantId)).chargeLinks;

      await batch(tenantId, 'charges', 500);

      const after = (await snapshotBillingTenant(ds, tenantId)).chargeLinks;
      expect(after.map((row) => Number(row['version']))).toEqual(
        before.map((row) => Number(row['version']) + 1),
      );
      expect(after.every((row) => row['payment_url'] === null && row['receipt_url'] === null)).toBe(
        true,
      );
    });
  });

  describe('locks (docs/LOCK_CATALOG.md: P-K1 → one statement, no explicit Billing lock)', () => {
    it("waits for a holder of the charge rows (the PROVIDER step's findByIdsForUpdate) and then scrubs the committed row", async () => {
      const { tenantId, chargeIds } = await seed();
      const { runner: holder, pid } = await openHolder();
      try {
        await holder.query(
          `SELECT 1 FROM "billing"."charges" WHERE "tenant_id" = $1 AND "id" = ANY($2::uuid[])
            ORDER BY "id" FOR UPDATE`,
          [tenantId, chargeIds],
        );
        // The holder's own committed-later write: what the batch must see once it gets the row.
        await holder.query(`UPDATE "billing"."charges" SET "status" = 'OVERDUE' WHERE "id" = $1`, [
          [...chargeIds].sort()[0],
        ]);

        let finished = false;
        const running = batch(tenantId, 'charges', 500).then((n) => {
          finished = true;
          return n;
        });
        await waitForParkedBehind(ds, pid);
        expect(finished).toBe(false);

        await holder.commitTransaction();

        expect(await running).toBe(2);
      } finally {
        await closeHolder(holder);
      }
      const snapshot = await snapshotBillingTenant(ds, tenantId);
      const lowest = [...chargeIds].sort()[0];
      expect(snapshot.chargeFacts.find((row) => row['id'] === lowest)?.['status']).toBe('OVERDUE');
      expect(snapshot.chargeLinks.every((row) => row['payment_url'] === null)).toBe(true);
    });

    // Mutation-checked in M27-S12: dropping `ORDER BY "id"` from the charges batch makes this
    // deadlock (the batch locks in heap order, the holder in id order).
    it('locks several charges in id order, so a holder that locks them one by one in id order never deadlocks with it', async () => {
      const tenantId = uuidv7();
      tenantIds.push(tenantId);
      const seeded = await seedBillingTenant(ds, { tenantId });
      const [low, high] = [...seeded.chargeIds].sort();
      // Re-insert the lower id last, so heap order is the opposite of id order.
      await ds.query(
        `CREATE TEMP TABLE IF NOT EXISTS "charge_move" AS SELECT * FROM "billing"."charges" WHERE FALSE`,
      );
      await ds.query(`DELETE FROM "charge_move"`);
      await ds.query(
        `INSERT INTO "charge_move" SELECT * FROM "billing"."charges" WHERE "id" = $1`,
        [low],
      );
      const [moved] = (await ds.query(`SELECT 1 FROM "charge_move"`)) as unknown[];
      expect(moved).toBeDefined();
      await ds.query(`DELETE FROM "billing"."charge_lines" WHERE "charge_id" = $1`, [low]);
      await ds.query(`DELETE FROM "billing"."charges" WHERE "id" = $1`, [low]);
      await ds.query(`INSERT INTO "billing"."charges" SELECT * FROM "charge_move"`);
      await ds.query(`DROP TABLE "charge_move"`);

      const { runner: holder, pid } = await openHolder();
      try {
        await holder.query(`SELECT 1 FROM "billing"."charges" WHERE "id" = $1 FOR UPDATE`, [low]);

        const running = batch(tenantId, 'charges', 500);
        // The batch is now waiting on the lowest id, so it holds no other charge row yet.
        await waitForParkedBehind(ds, pid);
        // The holder now locks the second charge, as a one-by-one locker in id order does.
        await holder.query(`SELECT 1 FROM "billing"."charges" WHERE "id" = $1 FOR UPDATE`, [high]);
        await holder.commitTransaction();

        expect(await running).toBe(2);
      } finally {
        await closeHolder(holder);
      }
    });

    it("waits for a manager's identity save holding the account row and the anonymised row wins", async () => {
      const { tenantId } = await seed();
      const { runner: holder, pid } = await openHolder();
      try {
        await holder.query(
          `SELECT 1 FROM "billing"."billing_accounts" WHERE "tenant_id" = $1 FOR UPDATE`,
          [tenantId],
        );
        await holder.query(
          `UPDATE "billing"."billing_accounts" SET "legal_name" = 'Typed by the manager'
            WHERE "tenant_id" = $1`,
          [tenantId],
        );

        let finished = false;
        const running = batch(tenantId, 'billing_accounts', 500).then((n) => {
          finished = true;
          return n;
        });
        await waitForParkedBehind(ds, pid);
        expect(finished).toBe(false);
        await holder.commitTransaction();

        expect(await running).toBe(1);
      } finally {
        await closeHolder(holder);
      }
      expect((await snapshotBillingTenant(ds, tenantId)).account).toMatchObject({
        legal_name: null,
        tax_id: null,
        billing_email: null,
      });
    });
  });
});
