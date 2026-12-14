import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S01: the single denormalized fact "a purge was requested" (`billing.subscriptions.purge_requested_at`)
// plus the operator audit vocabulary the later M27 stories need (`DELETE_TENANT`, `DEACTIVATE_TENANT`).
// Nothing reads the column yet; the access decision does from M27-S03.
//
// A separate migration rather than an edit of 1748500000039, which has already run in staging.
// Expand only: a nullable column (a catalog change, no table rewrite), a partial index and a wider
// CHECK, so every value the old constraint allowed is still allowed and no row can fail the VALIDATE.
//
// The index is standalone and partial: the cross-tenant batch reads that look for marked tenants
// carry no `tenant_id`, so a `tenant_id`-leading index could not be seeked
// (`docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job).
//
// The CHECK is replaced as DROP + ADD ... NOT VALID + a separate VALIDATE CONSTRAINT
// (`docs/ANTI_PATTERNS.md` § A plain ALTER TABLE), the shape of 1748500000042. Migrations run under
// `migrationsTransactionMode "all"`, so the lock is held to commit either way; `operator_audit` is
// a small append-only table, so that costs nothing, and no low-lock claim is made here.
//
// RETRY_PURGE is not added here: M27-S15 adds it in its own migration.
const CONSTRAINT = 'CHK_billing_operator_audit_action';
const OLD_ACTIONS = `'GRACE','SUSPEND','UNSUSPEND','SET_EXEMPT'`;
const NEW_ACTIONS = `${OLD_ACTIONS},'DELETE_TENANT','DEACTIVATE_TENANT'`;

async function replaceActionConstraint(queryRunner: QueryRunner, actions: string): Promise<void> {
  await queryRunner.query(`ALTER TABLE "billing"."operator_audit" DROP CONSTRAINT "${CONSTRAINT}"`);
  await queryRunner.query(`
    ALTER TABLE "billing"."operator_audit"
      ADD CONSTRAINT "${CONSTRAINT}"
      CHECK ("action" IN (${actions})) NOT VALID
  `);
  await queryRunner.query(
    `ALTER TABLE "billing"."operator_audit" VALIDATE CONSTRAINT "${CONSTRAINT}"`,
  );
}

export class AddPurgeRequestedAtToSubscriptions1748500000053 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "billing"."subscriptions" ADD COLUMN "purge_requested_at" timestamptz NULL`,
    );
    await queryRunner.query(`
      CREATE INDEX "IDX_billing_subscriptions_purge_requested_at"
        ON "billing"."subscriptions" ("purge_requested_at")
        WHERE "purge_requested_at" IS NOT NULL
    `);
    await replaceActionConstraint(queryRunner, NEW_ACTIONS);
  }

  // Rolling back deletes the audit rows of the two new actions first (the narrower CHECK could not
  // hold them): a decision taken at discovery, accepted by the user, that destroys those rows.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "billing"."operator_audit" WHERE "action" IN ('DELETE_TENANT','DEACTIVATE_TENANT')`,
    );
    await replaceActionConstraint(queryRunner, OLD_ACTIONS);
    await queryRunner.query(`DROP INDEX "billing"."IDX_billing_subscriptions_purge_requested_at"`);
    await queryRunner.query(
      `ALTER TABLE "billing"."subscriptions" DROP COLUMN "purge_requested_at"`,
    );
  }
}
