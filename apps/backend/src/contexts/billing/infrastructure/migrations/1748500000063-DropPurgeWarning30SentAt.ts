import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S22: the automatic clean-up sends one warning, seven days before the purge, so the 30-day mark
// has no writer and no reader. A contract step taken under the pre-production exception of
// `docs/DEFINITION_OF_DONE.md`: nothing ever wrote the column, so no row holds a value in any
// environment. `down()` puts the nullable column back.
export class DropPurgeWarning30SentAt1748500000063 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "billing"."subscriptions" DROP COLUMN IF EXISTS "purge_warning_30_sent_at"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "billing"."subscriptions" ADD COLUMN IF NOT EXISTS "purge_warning_30_sent_at" TIMESTAMPTZ`,
    );
  }
}
