// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { createCustomerIntegrationApp } from '../../../../test/utils/customer-integration-app';
import {
  countCustomers,
  deleteCustomerTenantRows,
  seedCustomers,
} from '../../../../test/utils/seed-customer-tenant';
import {
  CUSTOMER_TENANT_ERASER,
  ICustomerTenantEraser,
} from '../../application/ports/customer-tenant-eraser.port';
import { CUSTOMER_PURGE_TABLES } from '../../domain/customer-purge-tables';

interface ForeignKey {
  name: string;
  childSchema: string;
  child: string;
  parentSchema: string;
  parent: string;
}

describe('TypeOrmCustomerTenantEraserRepository (integration — real Postgres)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eraser: ICustomerTenantEraser;
  let txManager: ITransactionManager;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createCustomerIntegrationApp({ withPurgeKit: true }));
    eraser = app.get<ICustomerTenantEraser>(CUSTOMER_TENANT_ERASER);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
  });

  afterAll(async () => {
    await deleteCustomerTenantRows(ds, tenantIds);
    await app.close();
  });

  const seedTenant = async (customers: number): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await seedCustomers(ds, tenantId, customers);
    return tenantId;
  };

  async function foreignKeysOfCustomer(): Promise<ForeignKey[]> {
    return ds.query<ForeignKey[]>(
      `SELECT c.conname AS "name", cn.nspname AS "childSchema", child.relname AS "child",
              pn.nspname AS "parentSchema", parent.relname AS "parent"
         FROM pg_constraint c
         JOIN pg_class child ON child.oid = c.conrelid
         JOIN pg_namespace cn ON cn.oid = child.relnamespace
         JOIN pg_class parent ON parent.oid = c.confrelid
         JOIN pg_namespace pn ON pn.oid = parent.relnamespace
        WHERE c.contype = 'f' AND (cn.nspname = 'customer' OR pn.nspname = 'customer')
        ORDER BY child.relname, c.conname`,
    );
  }

  describe('the table list against the live schema', () => {
    it('has no foreign key into or out of the customer schema', async () => {
      expect((await foreignKeysOfCustomer()).map((fk) => fk.name)).toEqual([]);
    });

    it('lists every child before its parent for every foreign key inside the schema (vacuous today, a guard for the next table)', async () => {
      const order = new Map<string, number>(CUSTOMER_PURGE_TABLES.map((t, index) => [t, index]));

      const violations = (await foreignKeysOfCustomer())
        .filter((fk) => fk.child !== fk.parent)
        .filter((fk) => (order.get(fk.child) ?? Infinity) >= (order.get(fk.parent) ?? -Infinity))
        .map((fk) => `${fk.child} -> ${fk.parent} (${fk.name})`);

      expect(violations).toEqual([]);
    });

    it('lists every table of the customer schema that has a tenant_id column', async () => {
      const tables = (
        (await ds.query(
          `SELECT t."table_name" AS "name"
             FROM "information_schema"."tables" t
             JOIN "information_schema"."columns" c
               ON c."table_schema" = t."table_schema" AND c."table_name" = t."table_name"
            WHERE t."table_schema" = 'customer' AND t."table_type" = 'BASE TABLE'
              AND c."column_name" = 'tenant_id'`,
        )) as Array<{ name: string }>
      ).map((row) => row.name);

      const missing = tables.filter(
        (name) => !(CUSTOMER_PURGE_TABLES as readonly string[]).includes(name),
      );
      const unknown = CUSTOMER_PURGE_TABLES.filter((name) => !tables.includes(name));

      expect({ missing, unknown }).toEqual({ missing: [], unknown: [] });
    });

    it('has no table in the customer schema without a tenant_id column (the purge selects by it)', async () => {
      const rows = (await ds.query(
        `SELECT t."table_name" AS "name"
           FROM "information_schema"."tables" t
          WHERE t."table_schema" = 'customer' AND t."table_type" = 'BASE TABLE'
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
      await expect(eraser.deleteBatch(uuidv7(), 'customers', 10)).rejects.toThrow(
        'must run inside ITransactionManager.run()',
      );
    });

    it('deletes at most the limit of the tenant rows, one batch at a time, and nothing of another tenant', async () => {
      const tenantId = await seedTenant(5);
      const other = await seedTenant(2);

      const first = await txManager.run(() => eraser.deleteBatch(tenantId, 'customers', 1));
      const second = await txManager.run(() => eraser.deleteBatch(tenantId, 'customers', 3));
      const rest = await txManager.run(() => eraser.deleteBatch(tenantId, 'customers', 500));
      const none = await txManager.run(() => eraser.deleteBatch(tenantId, 'customers', 500));

      expect([first, second, rest, none]).toEqual([1, 3, 1, 0]);
      expect(await countCustomers(ds, other)).toBe(2);
    });

    it('reports whether the tenant still has rows in a table, only its own', async () => {
      const tenantId = await seedTenant(1);

      expect(await eraser.hasRows(tenantId, 'customers')).toBe(true);
      expect(await eraser.hasRows(uuidv7(), 'customers')).toBe(false);
    });

    it('refuses a table name outside the closed list before it reaches the SQL', async () => {
      const tenantId = uuidv7();
      // A plain string widened to the closed union: the one input the type forbids by design.
      const hostile: string = 'customers"; DROP TABLE x; --';
      const injected = hostile as (typeof CUSTOMER_PURGE_TABLES)[number];

      await expect(eraser.hasRows(tenantId, injected)).rejects.toThrow('is not a customer table');
      await expect(txManager.run(() => eraser.deleteBatch(tenantId, injected, 1))).rejects.toThrow(
        'is not a customer table',
      );
    });
  });
});
