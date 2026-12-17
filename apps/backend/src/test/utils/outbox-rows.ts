import { DataSource } from 'typeorm';

/** One persisted `shared.outbox` row, with the property names of `OutboxEventEntity`. */
export interface OutboxRowView {
  readonly id: string;
  readonly tenantId: string;
  readonly eventName: string;
  readonly dedupKey: string;
  /** The serialized envelope: its event fields, with the event's own fields under `data`. */
  readonly payload: Record<string, unknown> & { readonly data: Record<string, unknown> };
  readonly createdAt: Date;
  readonly publishedAt: Date | null;
}

export interface OutboxRowFilter {
  /** Only these tenants' rows; omitted means every row of the table. */
  readonly tenantIds?: readonly string[];
  readonly eventName?: string;
}

/**
 * The persisted outbox rows an integration spec asserts on, oldest first. The one place a spec
 * reads `shared.outbox`: a plain query, so a test app does not need `OutboxEventEntity`
 * registered, and every spec sees the same property names as the entity.
 */
export async function findOutboxRows(
  ds: DataSource,
  filter: OutboxRowFilter = {},
): Promise<OutboxRowView[]> {
  return ds.query<OutboxRowView[]>(
    `SELECT "id", "tenant_id" AS "tenantId", "event_name" AS "eventName", "dedup_key" AS "dedupKey",
            "payload", "created_at" AS "createdAt", "published_at" AS "publishedAt"
       FROM "shared"."outbox"
      WHERE ($1::uuid[] IS NULL OR "tenant_id" = ANY($1::uuid[]))
        AND ($2::text IS NULL OR "event_name" = $2)
      ORDER BY "created_at", "id"`,
    [filter.tenantIds ?? null, filter.eventName ?? null],
  );
}

/**
 * Removes what a spec's events left in the shared integration database: the inbox claims their
 * consumers took (a consumer reached through inline dispatch claims the event id), then the
 * outbox rows themselves. The inbox goes first because the rows are what name its event ids.
 */
export async function deleteOutboxRows(
  ds: DataSource,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) return;
  await ds.query(
    `DELETE FROM "shared"."inbox"
      WHERE "event_id" IN (SELECT "id" FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[]))`,
    [tenantIds],
  );
  await ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`, [tenantIds]);
}
