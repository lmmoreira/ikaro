// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { createNotificationIntegrationApp } from '../../../../test/utils/notification-integration-app';
import {
  countNotificationRows,
  deleteNotificationTenantRows,
  seedNotificationLogs,
  snapshotSharedTemplates,
} from '../../../../test/utils/seed-notification-tenant';
import { InMemoryNotificationDispatcher } from '../../../../test/infrastructure/in-memory-notification-dispatcher';
import {
  NOTIFICATION_TENANT_ERASER,
  INotificationTenantEraser,
} from '../../application/ports/notification-tenant-eraser.port';
import { NOTIFICATION_PURGE_TABLES } from '../../domain/notification-purge-tables';

interface ForeignKey {
  name: string;
  childSchema: string;
  child: string;
  parentSchema: string;
  parent: string;
}

describe('TypeOrmNotificationTenantEraserRepository (integration — real Postgres)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eraser: INotificationTenantEraser;
  let txManager: ITransactionManager;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createNotificationIntegrationApp({
      dispatcher: new InMemoryNotificationDispatcher(),
      withPurgeKit: true,
    }));
    eraser = app.get<INotificationTenantEraser>(NOTIFICATION_TENANT_ERASER);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
  });

  afterAll(async () => {
    await deleteNotificationTenantRows(ds, tenantIds);
    await app.close();
  });

  const seedTenant = async (logs: number): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await seedNotificationLogs(ds, tenantId, logs);
    return tenantId;
  };

  async function foreignKeysOfNotification(): Promise<ForeignKey[]> {
    return ds.query<ForeignKey[]>(
      `SELECT c.conname AS "name", cn.nspname AS "childSchema", child.relname AS "child",
              pn.nspname AS "parentSchema", parent.relname AS "parent"
         FROM pg_constraint c
         JOIN pg_class child ON child.oid = c.conrelid
         JOIN pg_namespace cn ON cn.oid = child.relnamespace
         JOIN pg_class parent ON parent.oid = c.confrelid
         JOIN pg_namespace pn ON pn.oid = parent.relnamespace
        WHERE c.contype = 'f' AND (cn.nspname = 'notification' OR pn.nspname = 'notification')
        ORDER BY child.relname, c.conname`,
    );
  }

  describe('the table list against the live schema', () => {
    it('has no foreign key into or out of the notification schema', async () => {
      expect((await foreignKeysOfNotification()).map((fk) => fk.name)).toEqual([]);
    });

    it('lists every child before its parent for every foreign key inside the schema (vacuous today, a guard for the next table)', async () => {
      const order = new Map<string, number>(
        NOTIFICATION_PURGE_TABLES.map((t, index) => [t, index]),
      );

      const violations = (await foreignKeysOfNotification())
        .filter((fk) => fk.child !== fk.parent)
        .filter((fk) => (order.get(fk.child) ?? Infinity) >= (order.get(fk.parent) ?? -Infinity))
        .map((fk) => `${fk.child} -> ${fk.parent} (${fk.name})`);

      expect(violations).toEqual([]);
    });

    it('has no trigger or rewrite rule on a notification table that could block or divert the delete', async () => {
      const triggers = (await ds.query(
        `SELECT c.relname AS "table", t.tgname AS "name"
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'notification' AND NOT t.tgisinternal`,
      )) as Array<{ table: string; name: string }>;
      const rules = (await ds.query(
        `SELECT tablename AS "table", rulename AS "name" FROM pg_rules WHERE schemaname = 'notification'`,
      )) as Array<{ table: string; name: string }>;

      expect({ triggers, rules }).toEqual({ triggers: [], rules: [] });
    });

    it('lists every table of the notification schema that has a tenant_id column', async () => {
      const tables = (
        (await ds.query(
          `SELECT t."table_name" AS "name"
             FROM "information_schema"."tables" t
             JOIN "information_schema"."columns" c
               ON c."table_schema" = t."table_schema" AND c."table_name" = t."table_name"
            WHERE t."table_schema" = 'notification' AND t."table_type" = 'BASE TABLE'
              AND c."column_name" = 'tenant_id'`,
        )) as Array<{ name: string }>
      ).map((row) => row.name);

      const missing = tables.filter(
        (name) => !(NOTIFICATION_PURGE_TABLES as readonly string[]).includes(name),
      );
      const unknown = NOTIFICATION_PURGE_TABLES.filter((name) => !tables.includes(name));

      expect({ missing, unknown }).toEqual({ missing: [], unknown: [] });
    });

    it('has no table in the notification schema without a tenant_id column (the purge selects by it; templates keep it nullable)', async () => {
      const rows = (await ds.query(
        `SELECT t."table_name" AS "name"
           FROM "information_schema"."tables" t
          WHERE t."table_schema" = 'notification' AND t."table_type" = 'BASE TABLE'
            AND NOT EXISTS (
              SELECT 1 FROM "information_schema"."columns" c
               WHERE c."table_schema" = t."table_schema" AND c."table_name" = t."table_name"
                 AND c."column_name" = 'tenant_id')`,
      )) as Array<{ name: string }>;

      expect(rows.map((row) => row.name)).toEqual([]);
    });
  });

  describe('deleteBatch and hasRows', () => {
    it('throws outside a transaction: the rows and the purge progress must commit together', async () => {
      await expect(eraser.deleteBatch(uuidv7(), 'notification_logs', 10)).rejects.toThrow(
        'must run inside ITransactionManager.run()',
      );
    });

    it('deletes at most the limit of the tenant rows, one batch at a time, and nothing of another tenant', async () => {
      const tenantId = await seedTenant(5);
      const other = await seedTenant(2);

      const first = await txManager.run(() => eraser.deleteBatch(tenantId, 'notification_logs', 1));
      const second = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'notification_logs', 3),
      );
      const rest = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'notification_logs', 500),
      );
      const none = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'notification_logs', 500),
      );

      expect([first, second, rest, none]).toEqual([1, 3, 1, 0]);
      expect((await countNotificationRows(ds, other)).notification_logs).toBe(2);
    });

    it('reports whether the tenant still has rows in a table, only its own', async () => {
      const tenantId = await seedTenant(1);

      expect(await eraser.hasRows(tenantId, 'notification_logs')).toBe(true);
      expect(await eraser.hasRows(uuidv7(), 'notification_logs')).toBe(false);
    });

    it('never deletes or reports a tenant-less template: a NULL tenant_id matches no tenant', async () => {
      const before = await snapshotSharedTemplates(ds);
      expect(before.length).toBeGreaterThan(0);

      const deleted = await txManager.run(() =>
        eraser.deleteBatch(uuidv7(), 'notification_templates', 500),
      );

      expect(deleted).toBe(0);
      expect(await snapshotSharedTemplates(ds)).toEqual(before);
    });

    it('refuses a table name outside the closed list before it reaches the SQL', async () => {
      const tenantId = uuidv7();
      // A plain string widened to the closed union: the one input the type forbids by design.
      const hostile: string = 'notification"; DROP TABLE x; --';
      const injected = hostile as (typeof NOTIFICATION_PURGE_TABLES)[number];

      await expect(eraser.hasRows(tenantId, injected)).rejects.toThrow(
        'is not a notification table',
      );
      await expect(txManager.run(() => eraser.deleteBatch(tenantId, injected, 1))).rejects.toThrow(
        'is not a notification table',
      );
    });
  });
});
