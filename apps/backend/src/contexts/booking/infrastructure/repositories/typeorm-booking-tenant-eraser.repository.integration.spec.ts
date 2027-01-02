// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import {
  countBookingRows,
  deleteBookingTenantRows,
  multiplyBookingRows,
  seedBookingTenant,
} from '../../../../test/utils/seed-booking-tenant';
import {
  BOOKING_TENANT_ERASER,
  IBookingTenantEraser,
} from '../../application/ports/booking-tenant-eraser.port';
import { BOOKING_PURGE_TABLES } from '../../domain/booking-purge-tables';

interface ForeignKey {
  name: string;
  childSchema: string;
  child: string;
  parentSchema: string;
  parent: string;
  columns: number[];
  childOid: number;
}

describe('TypeOrmBookingTenantEraserRepository (integration — real Postgres)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eraser: IBookingTenantEraser;
  let txManager: ITransactionManager;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createBookingIntegrationApp({ withPurgeKit: true }));
    eraser = app.get<IBookingTenantEraser>(BOOKING_TENANT_ERASER);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
  });

  afterAll(async () => {
    await deleteBookingTenantRows(ds, tenantIds);
    await app.close();
  });

  const seedTenant = async (): Promise<string> => {
    const tenantId = await seedBookingTenant(ds);
    tenantIds.push(tenantId);
    return tenantId;
  };

  async function foreignKeysOfBooking(): Promise<ForeignKey[]> {
    return ds.query<ForeignKey[]>(
      `SELECT c.conname AS "name", cn.nspname AS "childSchema", child.relname AS "child",
              pn.nspname AS "parentSchema", parent.relname AS "parent",
              c.conkey::int[] AS "columns", c.conrelid::int AS "childOid"
         FROM pg_constraint c
         JOIN pg_class child ON child.oid = c.conrelid
         JOIN pg_namespace cn ON cn.oid = child.relnamespace
         JOIN pg_class parent ON parent.oid = c.confrelid
         JOIN pg_namespace pn ON pn.oid = parent.relnamespace
        WHERE c.contype = 'f' AND (cn.nspname = 'booking' OR pn.nspname = 'booking')
        ORDER BY child.relname, c.conname`,
    );
  }

  describe('the table list against the live schema', () => {
    it('has no foreign key into or out of the booking schema from another schema', async () => {
      const crossSchema = (await foreignKeysOfBooking()).filter(
        (fk) => fk.childSchema !== 'booking' || fk.parentSchema !== 'booking',
      );

      expect(crossSchema.map((fk) => fk.name)).toEqual([]);
    });

    it('lists every child before its parent for every foreign key in pg_constraint', async () => {
      const order = new Map<string, number>(BOOKING_PURGE_TABLES.map((t, index) => [t, index]));

      const violations = (await foreignKeysOfBooking())
        .filter((fk) => fk.child !== fk.parent)
        .filter((fk) => (order.get(fk.child) ?? Infinity) >= (order.get(fk.parent) ?? -Infinity))
        .map((fk) => `${fk.child} -> ${fk.parent} (${fk.name})`);

      expect(violations).toEqual([]);
    });

    it('lists every table of the booking schema that has a tenant_id column (no exclusions today)', async () => {
      const tables = (
        (await ds.query(
          `SELECT t."table_name" AS "name"
             FROM "information_schema"."tables" t
             JOIN "information_schema"."columns" c
               ON c."table_schema" = t."table_schema" AND c."table_name" = t."table_name"
            WHERE t."table_schema" = 'booking' AND t."table_type" = 'BASE TABLE'
              AND c."column_name" = 'tenant_id'`,
        )) as Array<{ name: string }>
      ).map((row) => row.name);

      const missing = tables.filter(
        (name) => !(BOOKING_PURGE_TABLES as readonly string[]).includes(name),
      );
      const unknown = BOOKING_PURGE_TABLES.filter((name) => !tables.includes(name));

      expect({ missing, unknown }).toEqual({ missing: [], unknown: [] });
    });

    it('has no table in the booking schema without a tenant_id column (the purge selects by it)', async () => {
      const rows = (await ds.query(
        `SELECT t."table_name" AS "name"
           FROM "information_schema"."tables" t
          WHERE t."table_schema" = 'booking' AND t."table_type" = 'BASE TABLE'
            AND NOT EXISTS (
              SELECT 1 FROM "information_schema"."columns" c
               WHERE c."table_schema" = t."table_schema" AND c."table_name" = t."table_name"
                 AND c."column_name" = 'tenant_id')`,
      )) as Array<{ name: string }>;

      expect(rows.map((row) => row.name)).toEqual([]);
    });

    // A parent-row DELETE runs one foreign-key check per deleted row against each referencing
    // table. Postgres can seek that check on any index of the referencing table that leads with
    // `tenant_id` or with one of the FK columns; with none, every check is a sequential scan of the
    // whole table, all tenants. The purge erases children before parents, so a tenant-led index is
    // enough for it (the tenant has no child rows left to find); this guard fails for a future
    // booking table that has no usable index at all.
    it('gives every foreign key of the booking schema an index it can seek on', async () => {
      const foreignKeys = await foreignKeysOfBooking();
      const indexes = await ds.query<Array<{ tableOid: number; columns: number[] }>>(
        `SELECT i.indrelid::int AS "tableOid", string_to_array(i.indkey::text, ' ')::int[] AS "columns"
           FROM pg_index i
           JOIN pg_class t ON t.oid = i.indrelid
           JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE n.nspname = 'booking' AND i.indisvalid AND i.indpred IS NULL`,
      );
      const tenantColumn = await ds.query<Array<{ tableOid: number; attnum: number }>>(
        `SELECT a.attrelid::int AS "tableOid", a.attnum::int AS "attnum"
           FROM pg_attribute a
           JOIN pg_class t ON t.oid = a.attrelid
           JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE n.nspname = 'booking' AND a.attname = 'tenant_id' AND NOT a.attisdropped`,
      );
      const tenantAttnum = new Map(tenantColumn.map((row) => [row.tableOid, row.attnum]));

      const unseekable = foreignKeys
        .filter(
          (fk) =>
            !indexes.some((index) => {
              if (index.tableOid !== fk.childOid) return false;
              const leading = index.columns[0];
              return leading === tenantAttnum.get(fk.childOid) || fk.columns.includes(leading);
            }),
        )
        .map((fk) => `${fk.child} (${fk.name})`);

      expect(unseekable).toEqual([]);
    });
  });

  describe('deleteBatch and hasRows', () => {
    it('throws outside a transaction: the rows and the purge progress must commit together', async () => {
      await expect(eraser.deleteBatch(uuidv7(), 'bookings', 10)).rejects.toThrow(
        'must run inside ITransactionManager.run()',
      );
    });

    it('deletes at most the limit of the tenant rows, one batch at a time, and nothing of another tenant', async () => {
      const tenantId = await seedTenant();
      const other = await seedTenant();
      await multiplyBookingRows(ds, tenantId, 'booking_status_transitions', 4);
      const total = (await countBookingRows(ds, tenantId)).booking_status_transitions;
      expect(total).toBe(5);
      const otherBefore = await countBookingRows(ds, other);

      const first = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'booking_status_transitions', 1),
      );
      const second = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'booking_status_transitions', 3),
      );
      const rest = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'booking_status_transitions', 500),
      );
      const none = await txManager.run(() =>
        eraser.deleteBatch(tenantId, 'booking_status_transitions', 500),
      );

      expect([first, second, rest, none]).toEqual([1, 3, 1, 0]);
      expect(await countBookingRows(ds, other)).toEqual(otherBefore);
    });

    it('reports whether the tenant still has rows in a table, only its own', async () => {
      const tenantId = await seedTenant();
      const empty = uuidv7();

      expect(await eraser.hasRows(tenantId, 'bookings')).toBe(true);
      expect(await eraser.hasRows(empty, 'bookings')).toBe(false);
    });

    it('refuses a table name outside the closed list before it reaches the SQL', async () => {
      const tenantId = uuidv7();
      const injected =
        'bookings"; DROP TABLE x; --' as unknown as (typeof BOOKING_PURGE_TABLES)[number];

      await expect(eraser.hasRows(tenantId, injected)).rejects.toThrow('is not a booking table');
      await expect(txManager.run(() => eraser.deleteBatch(tenantId, injected, 1))).rejects.toThrow(
        'is not a booking table',
      );
    });
  });
});
