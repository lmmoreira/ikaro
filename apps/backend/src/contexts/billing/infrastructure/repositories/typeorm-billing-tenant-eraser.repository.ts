import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  deleteReturningBatch,
  deleteTenantRowsBatch,
} from '../../../../shared/infrastructure/purge/delete-tenant-rows-batch';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { IBillingTenantEraser } from '../../application/ports/billing-tenant-eraser.port';
import {
  BILLING_PURGE_TABLES,
  DELETE_TENANT_RETAINED_REASON,
  type BillingPurgeTable,
} from '../../domain/billing-purge-tables';

const BILLING_SCHEMA = 'billing';

/** A `billing_accounts` row with any personal column still set. The provider ids and terms version are kept. */
const ACCOUNT_PENDING = `("tax_id_type" IS NOT NULL OR "tax_id" IS NOT NULL OR "legal_name" IS NOT NULL
  OR "billing_email" IS NOT NULL OR "address" IS NOT NULL OR "auto_billing_label" IS NOT NULL
  OR "terms_accepted_by" IS NOT NULL)`;

/**
 * What an `operator_audit` payload must be once the purge ran: the fixed reason code for the
 * `DELETE_TENANT` row (the accountability evidence), empty for every other action. Fixed text, no
 * parameter: the allowlisted code comes from `DELETE_TENANT_RETAINED_REASON`.
 */
const AUDIT_TARGET_PAYLOAD = `(CASE WHEN "action" = 'DELETE_TENANT'
  THEN jsonb_build_object('reason', '${DELETE_TENANT_RETAINED_REASON}') ELSE '{}'::jsonb END)`;

/** A charge with a payment link, its expiry or a receipt link still stored. */
const CHARGE_PENDING = `("payment_url" IS NOT NULL OR "payment_url_expires_at" IS NOT NULL
  OR "receipt_url" IS NOT NULL)`;

const PENDING_PREDICATE: Record<BillingPurgeTable, string> = {
  signup_registrations: 'TRUE',
  billing_accounts: ACCOUNT_PENDING,
  operator_audit: `"payload" IS DISTINCT FROM ${AUDIT_TARGET_PAYLOAD}`,
  charges: CHARGE_PENDING,
};

/**
 * The tenant purge's raw-SQL access to the `billing` schema (UC-132, M27-S12). Every statement is
 * fixed text over a table of the closed `BILLING_PURGE_TABLES` (the type says so and
 * `assertKnownTable` fails loudly for anything a cast smuggled in), filters `tenant_id` and runs
 * on the purge kit's per-batch transaction, so it takes no Billing lock of its own: one statement,
 * implicit row locks after the work-row lock (docs/LOCK_CATALOG.md, P-K1).
 *
 * The account and audit batches pick their rows by primary key and repeat the pending test on the
 * outer statement. A `ctid` pick would silently change nothing when a concurrent writer (a manager's
 * identity save) updates the row while the batch waits for it: the new row version has a new `ctid`.
 *
 * The `charges` batch picks its ids `ORDER BY id … FOR UPDATE` and updates from that set, so it
 * locks several charge rows in the same deterministic order as the PROVIDER step's
 * `findByIdsForUpdate`, and bumps `version` so a stale optimistic `save()` fails instead of
 * writing a link back (B-C1).
 */
@Injectable()
export class TypeOrmBillingTenantEraserRepository implements IBillingTenantEraser {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async eraseBatch(tenantId: string, table: BillingPurgeTable, limit: number): Promise<number> {
    this.assertKnownTable(table);
    switch (table) {
      case 'signup_registrations':
        return deleteTenantRowsBatch(BILLING_SCHEMA, table, tenantId, limit);
      case 'billing_accounts':
        return this.anonymiseAccounts(tenantId, limit);
      case 'operator_audit':
        return this.blankAuditPayloads(tenantId, limit);
      case 'charges':
        return this.scrubChargeLinks(tenantId, limit);
    }
  }

  async hasPendingWork(tenantId: string, table: BillingPurgeTable): Promise<boolean> {
    this.assertKnownTable(table);
    const manager = getActiveEntityManager() ?? this.dataSource.manager;
    const rows = (await manager.query(
      `SELECT EXISTS (SELECT 1 FROM "${BILLING_SCHEMA}"."${table}"
                       WHERE "tenant_id" = $1 AND ${PENDING_PREDICATE[table]}) AS "present"`,
      [tenantId],
    )) as Array<{ present: boolean }>;
    return rows[0]?.present === true;
  }

  private anonymiseAccounts(tenantId: string, limit: number): Promise<number> {
    return deleteReturningBatch(
      'billing.billing_accounts',
      `UPDATE "billing"."billing_accounts"
          SET "tax_id_type" = NULL, "tax_id" = NULL, "legal_name" = NULL, "billing_email" = NULL,
              "address" = NULL, "auto_billing_label" = NULL, "terms_accepted_by" = NULL,
              "updated_at" = now()
        WHERE "tenant_id" = $1 AND ${ACCOUNT_PENDING}
          AND "id" IN (SELECT "id" FROM "billing"."billing_accounts"
                        WHERE "tenant_id" = $1 AND ${ACCOUNT_PENDING} LIMIT $2)
        RETURNING 1`,
      [tenantId, limit],
    );
  }

  private blankAuditPayloads(tenantId: string, limit: number): Promise<number> {
    return deleteReturningBatch(
      'billing.operator_audit',
      `UPDATE "billing"."operator_audit"
          SET "payload" = ${AUDIT_TARGET_PAYLOAD}
        WHERE "tenant_id" = $1 AND "payload" IS DISTINCT FROM ${AUDIT_TARGET_PAYLOAD}
          AND "id" IN (SELECT "id" FROM "billing"."operator_audit"
                        WHERE "tenant_id" = $1 AND "payload" IS DISTINCT FROM ${AUDIT_TARGET_PAYLOAD}
                        LIMIT $2)
        RETURNING 1`,
      [tenantId, limit],
    );
  }

  private scrubChargeLinks(tenantId: string, limit: number): Promise<number> {
    return deleteReturningBatch(
      'billing.charges',
      `WITH "batch" AS (
         SELECT "id" FROM "billing"."charges"
          WHERE "tenant_id" = $1 AND ${CHARGE_PENDING}
          ORDER BY "id" LIMIT $2 FOR UPDATE)
       UPDATE "billing"."charges" AS c
          SET "payment_url" = NULL, "payment_url_expires_at" = NULL, "receipt_url" = NULL,
              "version" = c."version" + 1, "updated_at" = now()
         FROM "batch"
        WHERE c."id" = "batch"."id" AND c."tenant_id" = $1
        RETURNING 1`,
      [tenantId, limit],
    );
  }

  private assertKnownTable(table: string): void {
    if (!(BILLING_PURGE_TABLES as readonly string[]).includes(table)) {
      throw new Error(`"${table}" is not a billing table the tenant purge erases`);
    }
  }
}
