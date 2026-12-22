import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S16b: the manager's discard of a never-paid tenant (UC-141) suspends it with the reason
// `SELF_DISCARD`, so the value joins `CHK_billing_subscriptions_suspension_reason_value`. Expand
// only: the set only grows, so `VALIDATE` cannot fail on existing rows. DROP + ADD ... NOT VALID
// + a separate VALIDATE CONSTRAINT (`docs/ANTI_PATTERNS.md` § A plain ALTER TABLE), the shape of
// 1748500000058 and 1748500000060. `1748500000039` has already run and is not edited. The column is
// VARCHAR(20) and `SELF_DISCARD` is 12 characters.
const CONSTRAINT = 'CHK_billing_subscriptions_suspension_reason_value';
const REASONS = `'NON_PAYMENT','CANCELED','PAYMENT_REVERSED','OPERATOR'`;
const REASONS_WITH_SELF_DISCARD = `${REASONS},'SELF_DISCARD'`;

async function replaceReasonConstraint(queryRunner: QueryRunner, reasons: string): Promise<void> {
  await queryRunner.query(`ALTER TABLE "billing"."subscriptions" DROP CONSTRAINT "${CONSTRAINT}"`);
  await queryRunner.query(`
    ALTER TABLE "billing"."subscriptions"
      ADD CONSTRAINT "${CONSTRAINT}"
      CHECK ("suspension_reason" IS NULL OR "suspension_reason" IN (${reasons})) NOT VALID
  `);
  await queryRunner.query(
    `ALTER TABLE "billing"."subscriptions" VALIDATE CONSTRAINT "${CONSTRAINT}"`,
  );
}

export class AddSelfDiscardSuspensionReason1748500000062 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await replaceReasonConstraint(queryRunner, REASONS_WITH_SELF_DISCARD);
  }

  // Down cannot keep a row that already uses the reason: the validation of the narrower set would fail.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await replaceReasonConstraint(queryRunner, REASONS);
  }
}
