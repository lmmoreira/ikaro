import { DataSource } from 'typeorm';
import { uuidv7 } from '../../shared/domain/uuid-v7';

/**
 * Seeds `count` customers for a tenant with one INSERT … SELECT, so a spec can put more than one
 * purge batch (500 rows) in the table without 1,000 round trips. Each row gets its own Google
 * `sub` (`<prefix>-<n>`), so the `(tenant_id, google_oauth_id)` unique key holds.
 */
export async function seedCustomers(
  ds: DataSource,
  tenantId: string,
  count: number,
  subPrefix = 'sub',
): Promise<void> {
  await ds.query(
    `INSERT INTO "customer"."customers" ("id", "tenant_id", "google_oauth_id", "email", "name")
     SELECT gen_random_uuid(), $1, $2 || '-' || n, 'c' || n || '@example.com', 'Cliente ' || n
       FROM generate_series(1, $3::int) AS n`,
    [tenantId, subPrefix, count],
  );
}

/** One customer with a given Google `sub`, the same person that can exist at another tenant. */
export async function seedCustomerWithSub(
  ds: DataSource,
  tenantId: string,
  googleOAuthId: string,
): Promise<void> {
  await ds.query(
    `INSERT INTO "customer"."customers" ("id", "tenant_id", "google_oauth_id", "email", "name")
     VALUES ($1, $2, $3, 'pessoa@example.com', 'Pessoa')`,
    [uuidv7(), tenantId, googleOAuthId],
  );
}

export async function countCustomers(ds: DataSource, tenantId: string): Promise<number> {
  const rows = (await ds.query(
    `SELECT count(*)::int AS "rows" FROM "customer"."customers" WHERE "tenant_id" = $1`,
    [tenantId],
  )) as Array<{ rows: number }>;
  return rows[0]?.rows ?? 0;
}

export async function deleteCustomerTenantRows(
  ds: DataSource,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) return;
  await ds.query(`DELETE FROM "customer"."customers" WHERE "tenant_id" = ANY($1::uuid[])`, [
    tenantIds,
  ]);
}

/** An `IN_PROGRESS` purge job, the row the work table's composite foreign key points at. */
export async function seedPurgeJob(ds: DataSource, tenantId: string): Promise<string> {
  const jobId = uuidv7();
  await ds.query(
    `INSERT INTO "billing"."tenant_purge_jobs" ("id", "tenant_id", "reason", "status", "requested_at")
     VALUES ($1, $2, 'OPERATOR_REQUEST', 'IN_PROGRESS', now())`,
    [jobId, tenantId],
  );
  return jobId;
}

export async function deletePurgeRows(ds: DataSource, tenantIds: readonly string[]): Promise<void> {
  if (tenantIds.length === 0) return;
  await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = ANY($1::uuid[])`, [
    tenantIds,
  ]);
  await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1::uuid[])`, [
    tenantIds,
  ]);
}
