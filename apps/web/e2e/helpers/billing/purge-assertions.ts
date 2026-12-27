import { expect } from '@playwright/test';
import { withClient } from '../db/e2e-db';
import { objectExists, storageObjectsOf } from './purge-seed';

// What the tenant-purge specs (M27-S24) assert about the database and storage after the erasure.
// Reads only; each assertion is per tenant, because the daily sweep acts on every due tenant of the
// stack and a count of jobs would be wrong.

// Billing keeps its fiscal and ledger rows and the shared infrastructure tables keep the purge's own
// bookkeeping (`docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`); every other schema is erased.
const KEPT_SCHEMAS: ReadonlySet<string> = new Set(['billing', 'shared']);

export type PurgeJobStatus = 'REQUESTED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';

export async function readPurgeJob(
  tenantId: string,
): Promise<{ id: string; status: PurgeJobStatus; reason: string; steps: string[] } | null> {
  return withClient(async (client) => {
    const jobs = await client.query<{ id: string; status: PurgeJobStatus; reason: string }>(
      `SELECT id, status, reason FROM billing.tenant_purge_jobs WHERE tenant_id = $1
        ORDER BY requested_at DESC LIMIT 1`,
      [tenantId],
    );
    if (jobs.rowCount === 0) return null;
    const steps = await client.query<{ participant: string }>(
      `SELECT participant FROM billing.tenant_purge_steps WHERE tenant_id = $1 AND job_id = $2
        ORDER BY completed_at`,
      [tenantId, jobs.rows[0].id],
    );
    return { ...jobs.rows[0], steps: steps.rows.map((row) => row.participant) };
  });
}

export async function waitForPurge(tenantId: string, status: PurgeJobStatus): Promise<void> {
  await expect
    .poll(async () => (await readPurgeJob(tenantId))?.status ?? 'NONE', {
      message: `the purge job of ${tenantId} to be ${status}`,
      timeout: 120_000,
      intervals: [500, 1000, 2000],
    })
    .toBe(status);
}

export async function tenantRowCounts(tenantId: string): Promise<Record<string, number>> {
  return withClient(async (client) => {
    const tables = await client.query<{ table_schema: string; table_name: string }>(
      `SELECT c.table_schema, c.table_name
         FROM information_schema.columns c
         JOIN information_schema.tables t
           ON t.table_schema = c.table_schema AND t.table_name = c.table_name
        WHERE c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE'
          AND c.table_schema NOT IN ('pg_catalog', 'information_schema')`,
    );
    const counts: Record<string, number> = {};
    for (const { table_schema, table_name } of tables.rows) {
      const result = await client.query<{ n: string }>(
        `SELECT count(*) AS n FROM "${table_schema}"."${table_name}" WHERE tenant_id = $1`,
        [tenantId],
      );
      counts[`${table_schema}.${table_name}`] = Number(result.rows[0].n);
    }
    return counts;
  });
}

export async function tenantRowExists(tenantId: string): Promise<boolean> {
  return withClient(async (client) => {
    const result = await client.query(`SELECT 1 FROM platform.tenants WHERE id = $1`, [tenantId]);
    return (result.rowCount ?? 0) > 0;
  });
}

// Every erased context is empty for the tenant, the tenant row and its slug are gone, and no storage
// object of the tenant is left in either bucket.
export async function expectTenantErased(tenantId: string): Promise<void> {
  const counts = await tenantRowCounts(tenantId);
  const leftovers = Object.entries(counts).filter(
    ([table, rows]) => !KEPT_SCHEMAS.has(table.split('.')[0]) && rows > 0,
  );
  expect(leftovers, 'tables still holding rows of the purged tenant').toEqual([]);
  expect(await tenantRowExists(tenantId)).toBe(false);
  for (const object of storageObjectsOf(tenantId)) {
    expect(await objectExists(object.bucket, object.name), `${object.name} was erased`).toBe(false);
  }
}

// Billing's retained rows are still there after the erasure: the charges (fiscal retention) and the
// ledger of the purge itself.
export async function expectBillingRetained(tenantId: string): Promise<void> {
  const counts = await tenantRowCounts(tenantId);
  expect(counts['billing.tenant_purge_jobs']).toBe(1);
  expect(counts['billing.subscriptions']).toBe(1);
}

// The seven-day warning is a notification log row of the tenant; the purge erases the tenant's logs
// with the rest, so a spec reads it BEFORE the erasure.
export async function purgeWarningsOf(tenantId: string): Promise<number> {
  return withClient(async (client) => {
    const result = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM notification.notification_logs
        WHERE tenant_id = $1 AND notification_type = 'tenant-purge-warning'`,
      [tenantId],
    );
    return Number(result.rows[0].n);
  });
}

// The reason the operator typed is validated at the edge and never stored: after the purge no audit row
// of the tenant holds it, only the fixed reason code.
export async function expectNoFreeTextInAudit(tenantId: string, typed: string): Promise<void> {
  const rows = await withClient((client) =>
    client.query(`SELECT to_jsonb(a) AS row FROM billing.operator_audit a WHERE tenant_id = $1`, [
      tenantId,
    ]),
  );
  expect(rows.rowCount).toBeGreaterThan(0);
  expect(JSON.stringify(rows.rows)).not.toContain(typed);
}
