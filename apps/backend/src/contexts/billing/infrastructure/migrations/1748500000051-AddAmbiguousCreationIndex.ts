import { MigrationInterface, QueryRunner } from 'typeorm';

// TD64: the self-heal resolver's selector. A charge cancelled while its provider creation call was
// in flight, whose answer was never stored, is `CANCELED` with creation still `PENDING`, no provider
// id and a recorded attempt. The job is cross-tenant (no `tenant_id`), so it needs its own standalone
// partial index in the selector's order, `(provider_creation_last_attempt_at, id)`; the three
// predicates repeat the query's literals so the planner can prove it. The index holds only those
// rows (none in a healthy system), so it costs nothing to maintain.
//
// Expand only: a new index, no column or constraint changes. `provider_creation_status = 'FAILED'`,
// which the resolver writes for a charge the provider never saw, is already allowed by
// `CHK_billing_charges_provider_creation_status`.
export class AddAmbiguousCreationIndex1748500000051 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX "IDX_billing_charges_ambiguous_creation"
        ON "billing"."charges" ("provider_creation_last_attempt_at", "id")
        WHERE "status" = 'CANCELED'
          AND "provider_creation_status" = 'PENDING'
          AND "provider_charge_id" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "billing"."IDX_billing_charges_ambiguous_creation"`);
  }
}
