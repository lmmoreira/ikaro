import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';

/** The Platform tables the tenant purge erases in bounded batches (M27-S14). A closed list: the table name is interpolated into the statement, so it is never caller text. */
export type TenantPurgeTable =
  | 'chatbot_messages'
  | 'chatbot_sessions'
  | 'lead_form_submission_question_refs'
  | 'lead_form_answers'
  | 'lead_form_submissions'
  | 'lead_form_configs'
  | 'hotsite_configs';

/**
 * Deletes at most `limit` of one tenant's rows from `table` and returns how many it deleted. Postgres
 * has no `DELETE … LIMIT`, so the batch is chosen by the inner select on `tenant_id` (the leading
 * column of every index here). It must run inside the purge kit's per-batch transaction, so the rows
 * and the progress commit together; called outside one it throws.
 */
export async function deleteTenantRowsBatch(
  table: TenantPurgeTable,
  tenantId: string,
  limit: number,
): Promise<number> {
  const manager = getActiveEntityManager();
  if (!manager) {
    throw new Error(`Purging "${table}" must run inside ITransactionManager.run()`);
  }
  const result = (await manager.query(
    `DELETE FROM "platform"."${table}"
     WHERE ctid IN (
       SELECT ctid FROM "platform"."${table}" WHERE "tenant_id" = $1 LIMIT $2
     )
     RETURNING 1`,
    [tenantId, limit],
  )) as unknown[] | [unknown[], number];
  // A transactional EntityManager can return DELETE … RETURNING as [rows, rowCount] rather than the
  // flat rows array (same driver shape TypeOrmChatbotSessionRepository.deleteOrphanedStartedBefore
  // normalizes).
  const rows = Array.isArray(result[0]) ? result[0] : (result as unknown[]);
  return rows.length;
}
