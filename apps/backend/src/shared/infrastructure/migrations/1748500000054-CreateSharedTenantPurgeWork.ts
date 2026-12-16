import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S04: the durable work row of every tenant-purge participant (docs/DATABASE_SCHEMA.md §
// `shared.tenant_purge_work`). Expand only: a new table, nothing else changes. The composite FK to
// `billing.tenant_purge_jobs (tenant_id, id)` (`UQ_billing_tenant_purge_jobs_tenant_id`, migration
// 1748500000039) makes a work row for a missing or another tenant's job impossible, so a restore
// that lost the job fails closed. The participant list mirrors `PURGE_PARTICIPANTS`.
export class CreateSharedTenantPurgeWork1748500000054 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "shared"."tenant_purge_work" (
        "tenant_id"        UUID         NOT NULL,
        "job_id"           UUID         NOT NULL,
        "participant"      VARCHAR(20)  NOT NULL,
        "counts"           JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "unknown_outcomes" JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "checkpoint"       JSONB        NOT NULL DEFAULT '{}'::jsonb,
        "lease_generation" BIGINT       NOT NULL DEFAULT 0,
        "lease_expires_at" TIMESTAMPTZ,
        "next_due_at"      TIMESTAMPTZ,
        "result"           JSONB,
        "completed_at"     TIMESTAMPTZ,
        "created_at"       TIMESTAMPTZ  NOT NULL DEFAULT now(),
        "updated_at"       TIMESTAMPTZ  NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shared_tenant_purge_work" PRIMARY KEY ("tenant_id", "job_id", "participant"),
        CONSTRAINT "FK_shared_tenant_purge_work_job" FOREIGN KEY ("tenant_id", "job_id")
          REFERENCES "billing"."tenant_purge_jobs" ("tenant_id", "id"),
        CONSTRAINT "CHK_shared_tenant_purge_work_participant" CHECK ("participant" IN (
          'BOOKING', 'CUSTOMER', 'STAFF', 'LOYALTY', 'NOTIFICATION',
          'PLATFORM', 'BILLING', 'STORAGE', 'PROVIDER'
        )),
        CONSTRAINT "CHK_shared_tenant_purge_work_objects" CHECK (
          jsonb_typeof("counts") = 'object'
          AND jsonb_typeof("unknown_outcomes") = 'object'
          AND jsonb_typeof("checkpoint") = 'object'
        ),
        CONSTRAINT "CHK_shared_tenant_purge_work_checkpoint_size"
          CHECK (octet_length("checkpoint"::text) <= 8192),
        CONSTRAINT "CHK_shared_tenant_purge_work_unknown_outcomes_size"
          CHECK (octet_length("unknown_outcomes"::text) <= 8192),
        CONSTRAINT "CHK_shared_tenant_purge_work_result_size"
          CHECK ("result" IS NULL OR octet_length("result"::text) <= 16384),
        CONSTRAINT "CHK_shared_tenant_purge_work_result_pair"
          CHECK (("result" IS NULL) = ("completed_at" IS NULL))
      )
    `);

    // Standalone partial indexes for the cross-tenant scan of the progress monitor (S15): an
    // existing (tenant_id, ...) index cannot be seeked without tenant_id in the query.
    await queryRunner.query(`
      CREATE INDEX "IDX_shared_tenant_purge_work_due"
        ON "shared"."tenant_purge_work" ("next_due_at") WHERE "completed_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_shared_tenant_purge_work_lease"
        ON "shared"."tenant_purge_work" ("lease_expires_at") WHERE "lease_expires_at" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "shared"."tenant_purge_work"`);
  }
}
