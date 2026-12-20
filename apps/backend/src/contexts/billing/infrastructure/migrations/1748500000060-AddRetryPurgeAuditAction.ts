import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S15: the operator "retry a purge" action (UC-149) leaves an audit row, so `RETRY_PURGE` joins
// the allowed actions. Expand only: the set only grows, so `VALIDATE` cannot fail on existing rows.
// Same shape as 1748500000058: DROP + ADD ... NOT VALID + a separate VALIDATE CONSTRAINT
// (`docs/ANTI_PATTERNS.md` § A plain ALTER TABLE). `operator_audit` is a small append-only table.
// 1748500000058 has already run and is not edited.
const CONSTRAINT = 'CHK_billing_operator_audit_action';
const ACTIONS = `'GRACE','SUSPEND','UNSUSPEND','SET_EXEMPT','DELETE_TENANT'`;
const ACTIONS_WITH_RETRY_PURGE = `${ACTIONS},'RETRY_PURGE'`;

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

export class AddRetryPurgeAuditAction1748500000060 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await replaceActionConstraint(queryRunner, ACTIONS_WITH_RETRY_PURGE);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await replaceActionConstraint(queryRunner, ACTIONS);
  }
}
