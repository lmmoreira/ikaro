import { getActiveEntityManager } from '../transaction-context';

/** A schema or table name is interpolated into the statement, so only lowercase snake case may reach it. */
const SQL_IDENTIFIER = /^[a-z][a-z0-9_]*$/;

function assertIdentifier(kind: 'schema' | 'table', value: string): void {
  if (!SQL_IDENTIFIER.test(value)) {
    throw new Error(`Purge ${kind} name "${value}" is not a lowercase snake-case identifier`);
  }
}

/**
 * Deletes at most `limit` of one tenant's rows from `schema.table` and returns how many it deleted
 * (the tenant purge's batched erase, M27-S14 for Platform and M27-S06 onward for every other
 * participant). Postgres has no `DELETE … LIMIT`, so the batch is chosen by the inner select on
 * `tenant_id` (the leading column of every index). It must run inside the purge kit's per-batch
 * transaction, so the rows and the progress commit together; called outside one it throws.
 *
 * A `ctid` pick is a snapshot of the rows' physical positions: a row that a concurrent writer updates
 * while the batch waits for it has a new `ctid`, so it is skipped and the batch returns fewer rows
 * (or 0) while rows remain (seen on the M27-S12 `UPDATE` batches, which pick by primary key for
 * that reason). The participant's pending-work verify pass is what catches it, so a caller must run
 * one and never treat a 0-row batch as proof that the table is empty.
 *
 * The schema and table are interpolated: each caller passes a name from its own closed list (a
 * union of literals), never caller text, and the identifier check here fails loudly on anything else.
 */
export async function deleteTenantRowsBatch(
  schema: string,
  table: string,
  tenantId: string,
  limit: number,
): Promise<number> {
  assertIdentifier('schema', schema);
  assertIdentifier('table', table);
  return deleteReturningBatch(
    `"${schema}"."${table}"`,
    `DELETE FROM "${schema}"."${table}"
     WHERE ctid IN (
       SELECT ctid FROM "${schema}"."${table}" WHERE "tenant_id" = $1 LIMIT $2
     )
     RETURNING 1`,
    [tenantId, limit],
  );
}

/**
 * Runs one `DELETE … RETURNING` batch on the purge kit's active transaction and returns how many
 * rows it deleted. The one place that holds the rule "a purge batch commits together with the
 * progress" and the driver's result shape, so a participant whose rows cannot be selected by
 * `tenant_id` alone (Loyalty's `balance_expiry_log`, reached through a join) shares it instead of
 * copying it. The caller passes a fixed statement it built from its own closed list, never text a
 * request supplied; `description` only names the target in the error.
 */
export async function deleteReturningBatch(
  description: string,
  sql: string,
  params: readonly unknown[],
): Promise<number> {
  const manager = getActiveEntityManager();
  if (!manager) {
    throw new Error(`Purging ${description} must run inside ITransactionManager.run()`);
  }
  const result = (await manager.query(sql, [...params])) as unknown[] | [unknown[], number];
  // A transactional EntityManager can return DELETE … RETURNING as [rows, rowCount] rather than the
  // flat rows array (same driver shape TypeOrmChatbotSessionRepository.deleteOrphanedStartedBefore
  // normalizes).
  const rows = Array.isArray(result[0]) ? result[0] : (result as unknown[]);
  return rows.length;
}
