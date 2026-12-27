import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../shared/domain/uuid-v7';
import { CHATBOT_MESSAGE_REPOSITORY } from '../../contexts/platform/application/ports/chatbot-message-repository.port';
import type { IChatbotMessageRepository } from '../../contexts/platform/application/ports/chatbot-message-repository.port';
import { CHATBOT_SESSION_REPOSITORY } from '../../contexts/platform/application/ports/chatbot-session-repository.port';
import type { IChatbotSessionRepository } from '../../contexts/platform/application/ports/chatbot-session-repository.port';
import { HOTSITE_CONFIG_REPOSITORY } from '../../contexts/platform/application/ports/hotsite-config-repository.port';
import type { IHotsiteConfigRepository } from '../../contexts/platform/application/ports/hotsite-config-repository.port';
import { LEAD_FORM_CONFIG_REPOSITORY } from '../../contexts/platform/application/ports/lead-form-config-repository.port';
import type { ILeadFormConfigRepository } from '../../contexts/platform/application/ports/lead-form-config-repository.port';
import { LEAD_FORM_SUBMISSION_REPOSITORY } from '../../contexts/platform/application/ports/lead-form-submission-repository.port';
import type { ILeadFormSubmissionRepository } from '../../contexts/platform/application/ports/lead-form-submission-repository.port';
import { TENANT_REPOSITORY } from '../../contexts/platform/application/ports/tenant-repository.port';
import type { ITenantRepository } from '../../contexts/platform/application/ports/tenant-repository.port';
import { PlatformModule } from '../../contexts/platform/platform.module';
import {
  ChatbotMessageBuilder,
  ChatbotSessionBuilder,
  HotsiteConfigBuilder,
  LeadFormConfigBuilder,
  LeadFormSubmissionBuilder,
  TenantBuilder,
} from '../builders/platform';
import { seedBillingTenant, type SeededBillingTenant } from './seed-billing-tenant';
import { seedBookingTenant } from './seed-booking-tenant';
import { seedCustomerWithSub, seedCustomers } from './seed-customer-tenant';
import { seedLoyalty } from './seed-loyalty-tenant';
import { seedNotificationLogs, seedNotificationTemplate } from './seed-notification-tenant';
import { seedStaff, seedStaffWithSub } from './seed-staff-tenant';

/**
 * One tenant with rows in every context, the way the spanning purge spec (M27-S24) needs it: the
 * Platform root and its chatbot, lead-form and hotsite rows, every `booking` table, customers,
 * staff, loyalty (with its expiry log and a redemption), notification logs and the billing rows
 * `seedBillingTenant` knows. The tenant is suspended for `suspendedForHours` with no purge job, so
 * the real operator delete creates it.
 */
export interface PurgeWorld {
  readonly tenantId: string;
  readonly slug: string;
  readonly billing: SeededBillingTenant;
  /** The Google subject seeded as a customer and as a staff member of this tenant. */
  readonly sharedSub: string;
}

export interface PurgeWorldOptions {
  readonly suspendedForHours?: number;
  readonly suspensionReason?: string;
  /** A Google subject that also exists at another tenant (invariants 5 and 6). */
  readonly sharedSub?: string;
}

export async function seedPurgeWorld(
  app: INestApplication,
  ds: DataSource,
  options: PurgeWorldOptions = {},
): Promise<PurgeWorld> {
  const get = <T>(token: symbol): T => app.select(PlatformModule).get<T>(token, { strict: true });
  const slug = `purge-world-${uuidv7().slice(-12)}`;
  const tenant = new TenantBuilder().withSlug(slug).build();
  await get<ITenantRepository>(TENANT_REPOSITORY).save(tenant);
  const tenantId = tenant.id;

  const session = new ChatbotSessionBuilder().withTenantId(tenantId).build();
  await get<IChatbotSessionRepository>(CHATBOT_SESSION_REPOSITORY).save(session);
  await get<IChatbotMessageRepository>(CHATBOT_MESSAGE_REPOSITORY).save(
    new ChatbotMessageBuilder().withTenantId(tenantId).withSessionId(session.id).build(),
  );
  await get<ILeadFormConfigRepository>(LEAD_FORM_CONFIG_REPOSITORY).save(
    new LeadFormConfigBuilder().withTenantId(tenantId).build(),
  );
  await get<ILeadFormSubmissionRepository>(LEAD_FORM_SUBMISSION_REPOSITORY).save(
    new LeadFormSubmissionBuilder()
      .withTenantId(tenantId)
      .withAnswers([
        { questionId: uuidv7(), questionLabel: 'Origem', questionType: 'TEXT', answerValue: 'x' },
      ])
      .build(),
  );
  await get<IHotsiteConfigRepository>(HOTSITE_CONFIG_REPOSITORY).save(
    new HotsiteConfigBuilder().withTenantId(tenantId).build(),
  );

  await seedBookingTenant(ds, tenantId);
  const sharedSub = options.sharedSub ?? `sub-${uuidv7()}`;
  await seedCustomers(ds, tenantId, 2);
  await seedCustomerWithSub(ds, tenantId, sharedSub);
  await seedStaff(ds, tenantId, 2);
  await seedStaffWithSub(ds, tenantId, sharedSub);
  await seedLoyalty(ds, tenantId, { entries: 3, expiryLogs: 2, redemptions: 2, balances: 2 });
  await seedNotificationLogs(ds, tenantId, 3);
  await seedNotificationTemplate(ds, tenantId);
  const billing = await seedBillingTenant(ds, {
    tenantId,
    suspendedForHours: options.suspendedForHours ?? 48,
    ...(options.suspensionReason ? { suspensionReason: options.suspensionReason } : {}),
  });
  return { tenantId, slug, billing, sharedSub };
}

/** Every base table, in any schema, that has a `tenant_id` column. */
export async function tablesWithTenantId(ds: DataSource): Promise<string[]> {
  const rows = (await ds.query(
    `SELECT c.table_schema || '.' || c.table_name AS "name"
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE'
        AND c.table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY 1`,
  )) as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

/** Rows a tenant owns in one table (by `tenant_id`); `platform.tenants` is keyed by `id`. */
export async function countTenantRows(
  ds: DataSource,
  table: string,
  tenantId: string,
): Promise<number> {
  const [schema, name] = table.split('.');
  const column = table === 'platform.tenants' ? 'id' : 'tenant_id';
  const [row] = (await ds.query(
    `SELECT count(*)::int AS "n" FROM "${schema}"."${name}" WHERE "${column}" = $1`,
    [tenantId],
  )) as Array<{ n: number }>;
  return row?.n ?? 0;
}

/**
 * The tables a purge keeps, per `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (the BILLING
 * row and the residual-data list). Every other table with a `tenant_id` is an erase target.
 */
export const KEPT_TABLES: Readonly<Record<string, string>> = {
  'billing.billing_accounts': 'anonymised in place: the provider ids hang off it',
  'billing.charges': 'fiscal retention (payment links and receipts scrubbed)',
  'billing.charge_lines': 'fiscal retention',
  'billing.provider_events': 'opaque ids tied to the kept charges, dedupes a late webhook',
  'billing.subscriptions': 'marked purge_requested_at, no personal data',
  'billing.subscription_items': 'no personal data, hangs off the kept subscription',
  'billing.tenant_purge_jobs': 'the purge ledger',
  'billing.tenant_purge_steps': 'the purge ledger',
  'billing.operator_audit': 'rows kept, payloads cleared except DELETE_TENANT',
  'shared.outbox': 'the purge events in flight, swept after 14 days',
  'shared.tenant_purge_work': 'verified job results of the participants',
};

/** Tables with no row before the purge on purpose: the flow itself creates them, or they are kept. */
export const NOT_SEEDED: Readonly<Record<string, string>> = {
  'billing.subscription_items': 'kept table; a suspended trial subscription has none',
  'billing.tenant_purge_jobs': 'created by the real delete under test',
  'billing.tenant_purge_steps': 'created by the participants under test',
  'shared.outbox': 'written by the flow under test',
  'shared.tenant_purge_work': 'written by the participants under test',
};

/** Removes every row a spec's tenants left, in any schema (kept rows included), FK order by retry. */
export async function deleteTenantRowsEverywhere(
  ds: DataSource,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) return;
  await ds.query(
    `DELETE FROM "shared"."inbox"
      WHERE "event_id" IN (SELECT "id" FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[]))`,
    [tenantIds],
  );
  await ds.query(
    `DELETE FROM "loyalty"."balance_expiry_log"
      WHERE "entry_id" IN (SELECT "id" FROM "loyalty"."loyalty_entries" WHERE "tenant_id" = ANY($1::uuid[]))`,
    [tenantIds],
  );
  let remaining = await tablesWithTenantId(ds);
  for (let pass = 0; pass < 6 && remaining.length > 0; pass += 1) {
    const failed: string[] = [];
    for (const table of remaining) {
      const [schema, name] = table.split('.');
      try {
        await ds.query(`DELETE FROM "${schema}"."${name}" WHERE "tenant_id" = ANY($1::uuid[])`, [
          tenantIds,
        ]);
      } catch {
        failed.push(table);
      }
    }
    remaining = failed;
  }
  await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, [tenantIds]);
}
