import { DataSource } from 'typeorm';
import { uuidv7 } from '../../shared/domain/uuid-v7';

/** Row counts of the two notification tables the tenant purge erases, for one tenant. */
export interface NotificationRowCounts {
  notification_logs: number;
  notification_templates: number;
}

/** One tenant-owned template (the one `tenant_id = X` row the NOTIFICATION purge step erases). */
export async function seedNotificationTemplate(ds: DataSource, tenantId: string): Promise<void> {
  await ds.query(
    `INSERT INTO "notification"."notification_templates"
       ("id", "tenant_id", "trigger_event", "channel", "locale", "subject", "body")
     VALUES ($1, $2, 'booking-approved-customer', 'EMAIL', 'pt-BR', 'Assunto', 'Corpo')`,
    [uuidv7(), tenantId],
  );
}

/**
 * Seeds `count` notification logs for a tenant with one INSERT … SELECT over a uuidv7 array, so a
 * spec can put more than one purge batch (500 rows) in the table without 1,000 round trips. Each
 * row gets its own `event_id`, so the `(tenant_id, event_id, notification_type, channel)` unique
 * key holds, and its own recipient e-mail.
 */
export async function seedNotificationLogs(
  ds: DataSource,
  tenantId: string,
  count: number,
): Promise<void> {
  const eventIds = Array.from({ length: count }, () => uuidv7());
  await ds.query(
    `INSERT INTO "notification"."notification_logs"
       ("id", "tenant_id", "event_id", "notification_type", "channel", "recipient_email", "status")
     SELECT ids.id, $1, ids.id, 'booking-approved-customer', 'EMAIL', 'cliente' || ids.n || '@example.com', 'SENT'
       FROM unnest($2::uuid[]) WITH ORDINALITY AS ids(id, n)`,
    [tenantId, eventIds],
  );
}

export async function countNotificationRows(
  ds: DataSource,
  tenantId: string,
): Promise<NotificationRowCounts> {
  const [logs] = (await ds.query(
    `SELECT count(*)::int AS "rows" FROM "notification"."notification_logs" WHERE "tenant_id" = $1`,
    [tenantId],
  )) as Array<{ rows: number }>;
  const [templates] = (await ds.query(
    `SELECT count(*)::int AS "rows" FROM "notification"."notification_templates" WHERE "tenant_id" = $1`,
    [tenantId],
  )) as Array<{ rows: number }>;
  return {
    notification_logs: logs?.rows ?? 0,
    notification_templates: templates?.rows ?? 0,
  };
}

/** One row of the tenant-less templates (global defaults and platform-scoped Billing e-mails). */
export interface SharedTemplateRow {
  id: string;
  trigger_event: string;
  channel: string;
  locale: string;
  subject: string;
  body_md5: string;
}

/**
 * Every `tenant_id IS NULL` template, in a stable order, with its content hashed: a count alone
 * can pass when one row is removed and another added, a snapshot cannot.
 */
export async function snapshotSharedTemplates(ds: DataSource): Promise<SharedTemplateRow[]> {
  return ds.query<SharedTemplateRow[]>(
    `SELECT "id", "trigger_event", "channel", "locale", "subject", md5("body") AS "body_md5"
       FROM "notification"."notification_templates"
      WHERE "tenant_id" IS NULL
      ORDER BY "id"`,
  );
}

export async function deleteNotificationTenantRows(
  ds: DataSource,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) return;
  await ds.query(
    `DELETE FROM "notification"."notification_logs" WHERE "tenant_id" = ANY($1::uuid[])`,
    [tenantIds],
  );
  await ds.query(
    `DELETE FROM "notification"."notification_templates" WHERE "tenant_id" = ANY($1::uuid[])`,
    [tenantIds],
  );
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
