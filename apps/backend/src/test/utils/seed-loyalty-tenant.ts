import { DataSource } from 'typeorm';
import { uuidv7 } from '../../shared/domain/uuid-v7';

/** Row counts of the four loyalty tables the tenant purge erases, for one tenant. */
export interface LoyaltyRowCounts {
  balance_expiry_log: number;
  loyalty_redemptions: number;
  loyalty_entries: number;
  loyalty_balances: number;
}

export interface SeedLoyaltyOptions {
  entries: number;
  /** How many of the entries also have a `balance_expiry_log` row (the first ones). */
  expiryLogs?: number;
  redemptions?: number;
  balances?: number;
}

/**
 * Seeds one tenant's loyalty data with `INSERT … SELECT` over uuidv7 arrays, so a spec can put
 * more than one purge batch (500 rows) in a table without thousands of round trips. Every entry
 * has its own booking line (the unique key) and expires in the past, as an expiry sweep would
 * have processed it. Returns the entry ids, so a spec can add a late log row for one of them.
 */
export async function seedLoyalty(
  ds: DataSource,
  tenantId: string,
  options: SeedLoyaltyOptions,
): Promise<string[]> {
  const { entries, expiryLogs = 0, redemptions = 0, balances = 0 } = options;
  const entryIds = Array.from({ length: entries }, () => uuidv7());
  if (entries > 0) {
    await ds.query(
      `INSERT INTO "loyalty"."loyalty_entries"
         ("id", "tenant_id", "customer_id", "booking_id", "booking_line_id", "service_id", "points", "expires_at")
       SELECT ids.id, $1, $2, $3, ids.line_id, $3, 10, now() - interval '1 day'
         FROM unnest($4::uuid[], $5::uuid[]) AS ids(id, line_id)`,
      [tenantId, uuidv7(), uuidv7(), entryIds, entryIds.map(() => uuidv7())],
    );
  }
  if (expiryLogs > 0) {
    await ds.query(
      `INSERT INTO "loyalty"."balance_expiry_log" ("entry_id") SELECT unnest($1::uuid[])`,
      [entryIds.slice(0, expiryLogs)],
    );
  }
  if (redemptions > 0) {
    await ds.query(
      `INSERT INTO "loyalty"."loyalty_redemptions" ("id", "tenant_id", "customer_id", "points_redeemed", "redeemed_by")
       SELECT ids.id, $1, $2, 5, $3 FROM unnest($4::uuid[]) AS ids(id)`,
      [tenantId, uuidv7(), uuidv7(), Array.from({ length: redemptions }, () => uuidv7())],
    );
  }
  if (balances > 0) {
    await ds.query(
      `INSERT INTO "loyalty"."loyalty_balances" ("tenant_id", "customer_id", "current_points")
       SELECT $1, ids.id, 10 FROM unnest($2::uuid[]) AS ids(id)`,
      [tenantId, Array.from({ length: balances }, () => uuidv7())],
    );
  }
  return entryIds;
}

/** A late expiry-log row for an entry that already exists: what an overlapping `ExpirePointsJob` writes. */
export async function insertExpiryLogRow(ds: DataSource, entryId: string): Promise<void> {
  await ds.query(`INSERT INTO "loyalty"."balance_expiry_log" ("entry_id") VALUES ($1)`, [entryId]);
}

export async function countLoyalty(ds: DataSource, tenantId: string): Promise<LoyaltyRowCounts> {
  const rows = (await ds.query(
    `SELECT
       (SELECT count(*)::int FROM "loyalty"."balance_expiry_log" l
          JOIN "loyalty"."loyalty_entries" e ON e."id" = l."entry_id" WHERE e."tenant_id" = $1) AS "balance_expiry_log",
       (SELECT count(*)::int FROM "loyalty"."loyalty_redemptions" WHERE "tenant_id" = $1) AS "loyalty_redemptions",
       (SELECT count(*)::int FROM "loyalty"."loyalty_entries" WHERE "tenant_id" = $1) AS "loyalty_entries",
       (SELECT count(*)::int FROM "loyalty"."loyalty_balances" WHERE "tenant_id" = $1) AS "loyalty_balances"`,
    [tenantId],
  )) as LoyaltyRowCounts[];
  return rows[0];
}

/** Deletes whatever a spec left for these tenants, children first (the log goes through its entry). */
export async function deleteLoyaltyTenantRows(
  ds: DataSource,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) return;
  await ds.query(
    `DELETE FROM "loyalty"."balance_expiry_log" WHERE "entry_id" IN (
       SELECT "id" FROM "loyalty"."loyalty_entries" WHERE "tenant_id" = ANY($1::uuid[]))`,
    [tenantIds],
  );
  for (const table of ['loyalty_redemptions', 'loyalty_entries', 'loyalty_balances']) {
    await ds.query(`DELETE FROM "loyalty"."${table}" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
  }
}

/** The expiry sweep's single global row, with a recognizable value a purge must leave alone. */
export async function seedSweepState(ds: DataSource, jobName: string): Promise<void> {
  await ds.query(
    `INSERT INTO "loyalty"."expiry_sweep_state" ("job_name", "processed_through")
     VALUES ($1, '2026-01-02T03:04:05.000Z') ON CONFLICT ("job_name") DO NOTHING`,
    [jobName],
  );
}

export async function readSweepState(
  ds: DataSource,
  jobName: string,
): Promise<{ processed_through: string; updated_at: string } | null> {
  const rows = (await ds.query(
    `SELECT "processed_through"::text AS "processed_through", "updated_at"::text AS "updated_at"
       FROM "loyalty"."expiry_sweep_state" WHERE "job_name" = $1`,
    [jobName],
  )) as Array<{ processed_through: string; updated_at: string }>;
  return rows[0] ?? null;
}

export async function deleteSweepState(ds: DataSource, jobName: string): Promise<void> {
  await ds.query(`DELETE FROM "loyalty"."expiry_sweep_state" WHERE "job_name" = $1`, [jobName]);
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
