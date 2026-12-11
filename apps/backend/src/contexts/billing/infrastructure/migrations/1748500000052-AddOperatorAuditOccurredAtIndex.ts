import { MigrationInterface, QueryRunner } from 'typeorm';

// M26-S36: the operator-intervention KPI counts `billing.operator_audit` rows across every tenant
// since a date (the daily `billing_kpi_daily` line). The query has no `tenant_id` predicate, and the
// existing `(tenant_id, occurred_at DESC)` index cannot be seeked without one, so it gets its own
// standalone index (`docs/DATABASE_SCHEMA.md` § Indexing Strategy: a cross-tenant system job).
//
// Expand only: a new index, no column or constraint changes. The table is append-only and small.
export class AddOperatorAuditOccurredAtIndex1748500000052 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX "IDX_billing_operator_audit_occurred_at"
        ON "billing"."operator_audit" ("occurred_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "billing"."IDX_billing_operator_audit_occurred_at"`);
  }
}
