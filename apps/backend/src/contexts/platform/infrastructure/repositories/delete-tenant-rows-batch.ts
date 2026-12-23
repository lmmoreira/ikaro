import { deleteTenantRowsBatch as deleteSchemaTenantRowsBatch } from '../../../../shared/infrastructure/purge/delete-tenant-rows-batch';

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
 * Deletes at most `limit` of one tenant's rows from a Platform table and returns how many it
 * deleted. The statement is the shared purge helper's (`shared/infrastructure/purge`), which every
 * participant uses; this wrapper only fixes the schema and the closed table list.
 */
export function deleteTenantRowsBatch(
  table: TenantPurgeTable,
  tenantId: string,
  limit: number,
): Promise<number> {
  return deleteSchemaTenantRowsBatch('platform', table, tenantId, limit);
}
