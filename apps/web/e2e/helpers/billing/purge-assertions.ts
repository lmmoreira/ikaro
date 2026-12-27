import { expect, type Page } from '@playwright/test';
import { withClient } from '../db/e2e-db';
import {
  erasedTablesHoldingRows,
  missingKeptRows,
  storageObjectsOf,
  unseededAndUnlisted,
  type KeptBillingRows,
} from './purge-checks';
import { objectExists } from './purge-seed';
import { readTenantAccess } from './suspension';

// What the tenant-purge specs (M27-S24) assert about the database and storage after the erasure.
// Reads only; each assertion is per tenant, because the daily sweep acts on every due tenant of the
// stack and a count of jobs would be wrong.

const WEB_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';

export type PurgeJobStatus = 'REQUESTED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';

export async function readPurgeJob(tenantId: string): Promise<{
  id: string;
  status: PurgeJobStatus;
  reason: string;
  requestedAt: string;
  steps: string[];
} | null> {
  return withClient(async (client) => {
    const jobs = await client.query<{
      id: string;
      status: PurgeJobStatus;
      reason: string;
      requestedAt: string;
    }>(
      `SELECT id, status, reason, requested_at::text AS "requestedAt"
         FROM billing.tenant_purge_jobs WHERE tenant_id = $1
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
  const leftovers = erasedTablesHoldingRows(await tenantRowCounts(tenantId));
  expect(leftovers, 'tables still holding rows of the purged tenant').toEqual([]);
  expect(await tenantRowExists(tenantId)).toBe(false);
  for (const object of storageObjectsOf(tenantId)) {
    expect(await objectExists(object.bucket, object.name), `${object.name} was erased`).toBe(false);
  }
}

// The ids of the charges and charge lines Billing keeps for fiscal retention, read BEFORE the purge so
// the check afterwards compares what existed, not whatever is left. A trial with no charges gives
// empty lists, which is a valid expectation.
export async function keptBillingRows(tenantId: string): Promise<KeptBillingRows> {
  return withClient(async (client) => {
    const charges = await client.query<{ id: string }>(
      `SELECT id FROM billing.charges WHERE tenant_id = $1 ORDER BY id`,
      [tenantId],
    );
    const lines = await client.query<{ id: string }>(
      `SELECT id FROM billing.charge_lines WHERE tenant_id = $1 ORDER BY id`,
      [tenantId],
    );
    return {
      charges: charges.rows.map((row) => row.id),
      chargeLines: lines.rows.map((row) => row.id),
    };
  });
}

// Billing keeps the account and charge rows, but their personal fields and payment links are cleared.
export async function expectBillingAnonymised(tenantId: string): Promise<void> {
  const account = await withClient((client) =>
    client.query(
      `SELECT tax_id_type, tax_id, legal_name, billing_email, address, auto_billing_label,
              terms_accepted_by FROM billing.billing_accounts WHERE tenant_id = $1`,
      [tenantId],
    ),
  );
  expect(account.rows.length, 'the billing account row is kept').toBe(1);
  expect(Object.values(account.rows[0]).filter((value) => value !== null)).toEqual([]);
  const links = await withClient((client) =>
    client.query(
      `SELECT payment_url, payment_url_expires_at, receipt_url FROM billing.charges
        WHERE tenant_id = $1`,
      [tenantId],
    ),
  );
  for (const row of links.rows) {
    expect(Object.values(row).filter((value) => value !== null)).toEqual([]);
  }
}

// Billing's retained rows are still there after the erasure: every charge and charge line that
// existed before it (fiscal retention), the subscription, and the ledger of the purge itself.
export async function expectBillingRetained(
  tenantId: string,
  before: KeptBillingRows,
): Promise<void> {
  expect(missingKeptRows(before, await keptBillingRows(tenantId))).toEqual([]);
  const counts = await tenantRowCounts(tenantId);
  expect(counts['billing.tenant_purge_jobs']).toBe(1);
  expect(counts['billing.subscriptions']).toBe(1);
}

// Every erased table holds a row BEFORE the purge or is listed with its reason, so the emptiness check
// afterwards cannot pass on a table nobody seeded.
export async function expectSeeded(tenantId: string): Promise<void> {
  expect(
    unseededAndUnlisted(await tenantRowCounts(tenantId)),
    'tables with no row before the purge that are not on the not-seeded list',
  ).toEqual([]);
}

// The moment the seven-day warning was recorded on the subscription: the row survives the purge, so
// it proves a warning was (or was never) sent after the notification logs are erased.
export async function readPurgeWarningMark(tenantId: string): Promise<string | null> {
  return withClient(async (client) => {
    const result = await client.query<{ mark: string | null }>(
      `SELECT purge_warning_7_sent_at::text AS mark FROM billing.subscriptions WHERE tenant_id = $1`,
      [tenantId],
    );
    return result.rows[0]?.mark ?? null;
  });
}

// From the request on the backend refuses every route of the tenant, billing included, and the
// access answer says the tenant is not operational.
export async function expectTenantSuspendedAnswer(page: Page, path: string): Promise<void> {
  const response = await page.request.get(`${WEB_URL}${path}`);
  expect(response.status(), `GET ${path}`).toBe(403);
  expect(await response.text()).toContain('TENANT_SUSPENDED');
}

export async function expectTenantNotOperational(tenantId: string): Promise<void> {
  expect((await readTenantAccess(tenantId)).operational).toBe(false);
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
