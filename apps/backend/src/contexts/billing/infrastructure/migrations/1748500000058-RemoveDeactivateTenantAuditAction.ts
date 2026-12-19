import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S03e: the operator "deactivate a tenant" action (M27-S16) was dropped, so nothing writes
// `DEACTIVATE_TENANT` and the code-side `OPERATOR_AUDIT_ACTIONS` no longer lists it. This narrows
// the CHECK that migration 1748500000053 widened, so the constraint keeps mirroring the constant.
//
// A contract step (it removes an allowed value), safe here because no code path ever wrote the
// value: `VALIDATE` fails closed if a row carried it, and the migration is never applied
// half-way (`migrationsTransactionMode "all"`). 1748500000053 has already run and is not edited.
// Same shape as 1748500000053: DROP + ADD ... NOT VALID + a separate VALIDATE CONSTRAINT
// (`docs/ANTI_PATTERNS.md` § A plain ALTER TABLE). `operator_audit` is a small append-only table.
//
// RETRY_PURGE is not added here: M27-S15 adds it on top of this set in its own migration.
const CONSTRAINT = 'CHK_billing_operator_audit_action';
const ACTIONS = `'GRACE','SUSPEND','UNSUSPEND','SET_EXEMPT','DELETE_TENANT'`;
const ACTIONS_WITH_DEACTIVATE = `${ACTIONS},'DEACTIVATE_TENANT'`;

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

export class RemoveDeactivateTenantAuditAction1748500000058 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await replaceActionConstraint(queryRunner, ACTIONS);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await replaceActionConstraint(queryRunner, ACTIONS_WITH_DEACTIVATE);
  }
}
