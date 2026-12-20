import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S15: `shared.tenant_purge_work.next_due_at` and its two standalone partial indexes existed only
// for the progress monitor and the five-minute recovery cron, which the owner dropped on 2026-12-19
// (docs/discovery/tenant-purge/tenant-purge.md): recovery is the stall display plus the operator's
// manual retry, so nothing reads or writes them. A contract step, taken under the pre-production
// exception of `docs/DEFINITION_OF_DONE.md`: no non-test code calls `TenantPurgeWorkService` or
// `RequestTenantPurgeUseCase` and no participant handler exists, so no work row can exist in any
// environment. 1748500000054 has already run and is not edited. The lease columns stay.
export class DropPurgeWorkNextDueAt1748500000061 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "shared"."IDX_shared_tenant_purge_work_due"`);
    await queryRunner.query(`DROP INDEX "shared"."IDX_shared_tenant_purge_work_lease"`);
    await queryRunner.query(`ALTER TABLE "shared"."tenant_purge_work" DROP COLUMN "next_due_at"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "shared"."tenant_purge_work" ADD COLUMN "next_due_at" TIMESTAMPTZ`,
    );
    await queryRunner.query(`
      CREATE INDEX "IDX_shared_tenant_purge_work_due"
        ON "shared"."tenant_purge_work" ("next_due_at") WHERE "completed_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_shared_tenant_purge_work_lease"
        ON "shared"."tenant_purge_work" ("lease_expires_at") WHERE "lease_expires_at" IS NOT NULL
    `);
  }
}
