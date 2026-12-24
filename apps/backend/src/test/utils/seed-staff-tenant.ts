import { DataSource } from 'typeorm';
import { uuidv7 } from '../../shared/domain/uuid-v7';

/**
 * Seeds `count` staff for a tenant with one INSERT … SELECT over a uuidv7 array, so a spec can put
 * more than one purge batch (500 rows) in the table without 1,000 round trips. Each row gets its
 * own Google `sub` (`<prefix>-<n>`) and e-mail, so both unique keys hold; the first is a MANAGER.
 */
export async function seedStaff(
  ds: DataSource,
  tenantId: string,
  count: number,
  subPrefix = 'sub',
): Promise<void> {
  const ids = Array.from({ length: count }, () => uuidv7());
  await ds.query(
    `INSERT INTO "staff"."staff" ("id", "tenant_id", "google_oauth_id", "email", "role", "is_active", "name")
     SELECT ids.id, $1, $2 || '-' || ids.n, 's' || ids.n || '@example.com',
            CASE WHEN ids.n = 1 THEN 'MANAGER' ELSE 'STAFF' END, true, 'Equipe ' || ids.n
       FROM unnest($3::uuid[]) WITH ORDINALITY AS ids(id, n)`,
    [tenantId, subPrefix, ids],
  );
}

/** One active MANAGER with a given Google `sub`: the same person can staff another tenant too (invariant 6). */
export async function seedStaffWithSub(
  ds: DataSource,
  tenantId: string,
  googleOAuthId: string,
): Promise<void> {
  await ds.query(
    `INSERT INTO "staff"."staff" ("id", "tenant_id", "google_oauth_id", "email", "role", "is_active", "name")
     VALUES ($1, $2, $3, 'pessoa@example.com', 'MANAGER', true, 'Pessoa')`,
    [uuidv7(), tenantId, googleOAuthId],
  );
}

export async function countStaff(ds: DataSource, tenantId: string): Promise<number> {
  const rows = (await ds.query(
    `SELECT count(*)::int AS "rows" FROM "staff"."staff" WHERE "tenant_id" = $1`,
    [tenantId],
  )) as Array<{ rows: number }>;
  return rows[0]?.rows ?? 0;
}

export async function deleteStaffTenantRows(
  ds: DataSource,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) return;
  await ds.query(`DELETE FROM "staff"."staff" WHERE "tenant_id" = ANY($1::uuid[])`, [tenantIds]);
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

/** The columns a sign-in at the surviving tenant depends on, to prove an erasure left them intact. */
export async function readStaffSignInRow(
  ds: DataSource,
  tenantId: string,
  googleOAuthId: string,
): Promise<{ role: string; is_active: boolean } | null> {
  const rows = (await ds.query(
    `SELECT "role", "is_active" FROM "staff"."staff" WHERE "tenant_id" = $1 AND "google_oauth_id" = $2`,
    [tenantId, googleOAuthId],
  )) as Array<{ role: string; is_active: boolean }>;
  return rows[0] ?? null;
}
