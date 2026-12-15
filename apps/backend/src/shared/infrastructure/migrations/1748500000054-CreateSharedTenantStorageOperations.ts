import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S03c: durable record of external storage work a tenant has outstanding (an upload
// reservation: placeholder created, signed PUT issued, not yet promoted or expired). The purge's
// STORAGE step reads it to know whether capabilities it must not outlive are still live. Expand
// only: a new table, nothing existing changes. Rows are short-lived: a reservation expires with its
// signed URL and the next reservation of the same tenant deletes expired ones.
export class CreateSharedTenantStorageOperations1748500000054 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "shared"."tenant_storage_operations" (
        "tenant_id"    UUID         NOT NULL,
        "id"           UUID         NOT NULL,
        "storage_path" TEXT         NOT NULL,
        "bucket"       VARCHAR(10)  NOT NULL,
        "status"       VARCHAR(10)  NOT NULL,
        "generation"   TEXT,
        "expires_at"   TIMESTAMPTZ  NOT NULL,
        "created_at"   TIMESTAMPTZ  NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shared_tenant_storage_operations" PRIMARY KEY ("tenant_id", "id"),
        CONSTRAINT "UQ_shared_tenant_storage_operations_path" UNIQUE ("tenant_id", "storage_path"),
        CONSTRAINT "CHK_shared_tenant_storage_operations_status"
          CHECK ("status" IN ('RESERVED', 'READY')),
        CONSTRAINT "CHK_shared_tenant_storage_operations_bucket"
          CHECK ("bucket" IN ('private', 'public')),
        CONSTRAINT "CHK_shared_tenant_storage_operations_generation"
          CHECK (("status" = 'RESERVED') = ("generation" IS NULL))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_shared_tenant_storage_operations_expiry"
        ON "shared"."tenant_storage_operations" ("tenant_id", "expires_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "shared"."tenant_storage_operations"`);
  }
}
