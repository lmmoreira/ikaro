// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { explainPlan, indexNamesOf } from '../../../../test/utils/explain-plan';
import { createLoyaltyIntegrationApp } from '../../../../test/utils/loyalty-integration-app';
import {
  countLoyalty,
  deleteLoyaltyTenantRows,
  seedLoyalty,
} from '../../../../test/utils/seed-loyalty-tenant';
import {
  LOYALTY_TENANT_ERASER,
  ILoyaltyTenantEraser,
} from '../../application/ports/loyalty-tenant-eraser.port';
import { LOYALTY_PURGE_KEPT_TABLES, LOYALTY_PURGE_TABLES } from '../../domain/loyalty-purge-tables';
import { EXPIRY_LOG_DELETE_BATCH_SQL } from './typeorm-loyalty-tenant-eraser.repository';

interface ForeignKey {
  name: string;
  child: string;
  parent: string;
}

describe('TypeOrmLoyaltyTenantEraserRepository (integration — real Postgres)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eraser: ILoyaltyTenantEraser;
  let txManager: ITransactionManager;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createLoyaltyIntegrationApp({ withPurgeKit: true }));
    eraser = app.get<ILoyaltyTenantEraser>(LOYALTY_TENANT_ERASER);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
  });

  afterAll(async () => {
    await deleteLoyaltyTenantRows(ds, tenantIds);
    await app.close();
  });

  const seedTenant = async (entries: number, expiryLogs: number): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await seedLoyalty(ds, tenantId, { entries, expiryLogs, redemptions: 2, balances: 2 });
    return tenantId;
  };

  // Only keys between two tables of the loyalty schema: another spec may hold a temporary key from
  // a table of its own into `loyalty_entries`, and that is not part of the schema's design.
  async function loyaltyForeignKeys(): Promise<ForeignKey[]> {
    return ds.query<ForeignKey[]>(
      `SELECT c.conname AS "name", child.relname AS "child", parent.relname AS "parent"
         FROM pg_constraint c
         JOIN pg_class child ON child.oid = c.conrelid
         JOIN pg_namespace cn ON cn.oid = child.relnamespace
         JOIN pg_class parent ON parent.oid = c.confrelid
         JOIN pg_namespace pn ON pn.oid = parent.relnamespace
        WHERE c.contype = 'f' AND cn.nspname = 'loyalty' AND pn.nspname = 'loyalty'
        ORDER BY child.relname, c.conname`,
    );
  }

  async function loyaltyTables(): Promise<Array<{ name: string; hasTenantId: boolean }>> {
    return ds.query(
      `SELECT t."table_name" AS "name",
              EXISTS (SELECT 1 FROM "information_schema"."columns" c
                       WHERE c."table_schema" = t."table_schema" AND c."table_name" = t."table_name"
                         AND c."column_name" = 'tenant_id') AS "hasTenantId"
         FROM "information_schema"."tables" t
        WHERE t."table_schema" = 'loyalty' AND t."table_type" = 'BASE TABLE'
        ORDER BY t."table_name"`,
    );
  }

  describe('the table list against the live schema', () => {
    it('lists every child before its parent for every foreign key inside the loyalty schema', async () => {
      const order = new Map<string, number>(LOYALTY_PURGE_TABLES.map((t, index) => [t, index]));

      const keys = await loyaltyForeignKeys();
      const violations = keys
        .filter((fk) => (order.get(fk.child) ?? Infinity) >= (order.get(fk.parent) ?? -Infinity))
        .map((fk) => `${fk.child} -> ${fk.parent} (${fk.name})`);

      // The log's key to the entries is the one the order exists for: it must be found, not vacuous.
      expect(keys.map((fk) => `${fk.child} -> ${fk.parent}`)).toContain(
        'balance_expiry_log -> loyalty_entries',
      );
      expect(violations).toEqual([]);
    });

    it('accounts for every table of the loyalty schema: erased, or on the explicit kept list', async () => {
      const tables = (await loyaltyTables()).map((table) => table.name);

      const accounted: string[] = [...LOYALTY_PURGE_TABLES, ...LOYALTY_PURGE_KEPT_TABLES];
      const missing = tables.filter((name) => !accounted.includes(name));
      const unknown = accounted.filter((name) => !tables.includes(name));

      expect({ missing, unknown }).toEqual({ missing: [], unknown: [] });
    });

    it('lists every table with a tenant_id column, and the only listed table without one is the expiry log', async () => {
      const tables = await loyaltyTables();
      const listed: readonly string[] = LOYALTY_PURGE_TABLES;

      const withTenant = tables.filter((table) => table.hasTenantId).map((table) => table.name);
      const unlistedWithTenant = withTenant.filter((name) => !listed.includes(name));
      const listedWithoutTenant = tables
        .filter((table) => !table.hasTenantId && listed.includes(table.name))
        .map((table) => table.name);

      expect(unlistedWithTenant).toEqual([]);
      expect(listedWithoutTenant).toEqual(['balance_expiry_log']);
    });

    it('has no trigger or rewrite rule on a loyalty table that could block or divert a delete', async () => {
      const triggers = await ds.query(
        `SELECT c.relname AS "table", t.tgname AS "name"
           FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'loyalty' AND NOT t.tgisinternal`,
      );
      const rules = await ds.query(
        `SELECT tablename AS "table", rulename AS "name" FROM pg_rules WHERE schemaname = 'loyalty'`,
      );

      expect({ triggers, rules }).toEqual({ triggers: [], rules: [] });
    });
  });

  describe('deleteBatch and hasRows', () => {
    it('throws outside a transaction for every table: the rows and the purge progress must commit together', async () => {
      for (const table of LOYALTY_PURGE_TABLES) {
        await expect(eraser.deleteBatch(uuidv7(), table, 10)).rejects.toThrow(
          'must run inside ITransactionManager.run()',
        );
      }
    });

    it("deletes at most `limit` of the tenant's rows per batch and reports the exact count", async () => {
      const tenantId = await seedTenant(5, 5);

      const first = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'balance_expiry_log', 3),
      );
      const second = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'balance_expiry_log', 3),
      );
      const third = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'balance_expiry_log', 3),
      );

      expect([first, second, third]).toEqual([3, 2, 0]);
      expect((await countLoyalty(ds, tenantId)).loyalty_entries).toBe(5);
    });

    it("reaches another tenant's expiry log only through its own entries", async () => {
      const a = await seedTenant(4, 4);
      const b = await seedTenant(4, 4);

      await txManager.run(() => eraser.deleteBatch(a, 'balance_expiry_log', 100));

      expect((await countLoyalty(ds, a)).balance_expiry_log).toBe(0);
      expect((await countLoyalty(ds, b)).balance_expiry_log).toBe(4);
      expect(await eraser.hasRows(a, 'balance_expiry_log')).toBe(false);
      expect(await eraser.hasRows(b, 'balance_expiry_log')).toBe(true);
    });

    it('reports rows of the tenant per table, and none for a tenant without any', async () => {
      const tenantId = await seedTenant(1, 0);

      for (const table of ['loyalty_redemptions', 'loyalty_entries', 'loyalty_balances'] as const) {
        expect(await eraser.hasRows(tenantId, table)).toBe(true);
        expect(await eraser.hasRows(uuidv7(), table)).toBe(false);
      }
      expect(await eraser.hasRows(tenantId, 'balance_expiry_log')).toBe(false);
    });

    it('refuses a table name outside the closed list before it reaches the SQL', async () => {
      const tenantId = uuidv7();
      // A plain string widened to the closed union: the one input the type forbids by design.
      const hostile: string = 'expiry_sweep_state';
      const injected = hostile as (typeof LOYALTY_PURGE_TABLES)[number];

      await expect(eraser.hasRows(tenantId, injected)).rejects.toThrow('is not a loyalty table');
      await expect(txManager.run(() => eraser.deleteBatch(tenantId, injected, 1))).rejects.toThrow(
        'is not a loyalty table',
      );
    });
  });

  // A floor, not proof at scale: a near-empty test table makes the planner's choice weak evidence
  // (`docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little
  // about a small test table), so the other index of the entries table is dropped inside the
  // rolled-back transaction and the plan can only seek the tenant's entries by the index the
  // story relies on.
  describe('the expiry log batch plan', () => {
    it("selects the tenant's entries through IDX_loyalty_entries_tenant_id and never scans the entries table", async () => {
      const tenantId = await seedTenant(20, 20);

      const plan = await explainPlan(ds, EXPIRY_LOG_DELETE_BATCH_SQL, [tenantId, 500], {
        onlyIndex: { table: 'loyalty.loyalty_entries', keep: 'IDX_loyalty_entries_tenant_id' },
      });

      expect(plan).toUseIndex('IDX_loyalty_entries_tenant_id');
      expect(plan).toHaveNoSeqScan({ relation: 'loyalty_entries' });
      // The log side is a probe by its primary key (an index condition on `entry_id`), not a scan of the log.
      const logProbe = plan.nodes.find(
        (node) =>
          node['Index Name'] === 'PK_balance_expiry_log' &&
          /entry_id/.test(node['Index Cond'] ?? ''),
      );
      expect(logProbe).toBeDefined();
      expect(plan).toHaveNoSeqScan({ relation: 'balance_expiry_log' });
      expect(indexNamesOf(plan)).not.toContain('IDX_loyalty_entries_expires_at');
    });
  });
});
