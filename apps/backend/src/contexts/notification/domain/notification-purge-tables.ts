/**
 * Every table of the `notification` schema, in the order a tenant purge erases them (UC-132, M27-S10):
 * children before parents. No foreign key enters or leaves the schema, so the order is free; the
 * list is data so a new table is one entry here, and the schema-completeness integration test fails
 * until it is added.
 *
 * `notification_templates.tenant_id` is nullable: the global defaults and the platform-scoped
 * Billing templates have `tenant_id IS NULL`. The adapter deletes `WHERE "tenant_id" = $1`, which
 * never matches a NULL, so those rows survive without any extra code.
 */
export const NOTIFICATION_PURGE_TABLES = ['notification_logs', 'notification_templates'] as const;

export type NotificationPurgeTable = (typeof NOTIFICATION_PURGE_TABLES)[number];
