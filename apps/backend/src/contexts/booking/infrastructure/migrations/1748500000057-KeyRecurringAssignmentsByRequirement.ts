import { MigrationInterface, QueryRunner } from 'typeorm';

// TD72 Story 3 — a recurring schedule's pick records the requirement it fills.
//
// 1. Drop the foreign key from `requirement_id` to the requirements: it had no ON DELETE, so it
//    would refuse any service edit that removes a requirement a schedule points at.
// 2. Backfill `requirement_id` of the rows written before this story (always NULL until now). A
//    row is matched to the service's CUSTOMER_CHOICE requirement of its resource type only when
//    exactly one requirement of that type exists, which is what a service held while the type was
//    its identity; an ambiguous or missing match stays NULL, and a NULL id is never resolved by type
//    afterwards (an approval refuses it). Story 1's migration backfilled the booking assignments
//    only, not these rows.
// 3. Add the foreign key back with ON DELETE SET NULL on the requirement column alone (PostgreSQL
//    15+: without the column list the action would also null `tenant_id`, which is NOT NULL). It is
//    added NOT VALID and validated in its own statement so the table is not held for the scan.
//    Removing a requirement now leaves the schedule's row in place with no requirement.
// 4. One pick per requirement of a schedule, enforced by the database: a partial unique index, so
//    NULL ids (legacy rows, removed requirements) stay unconstrained.
//
// Rollout: a revision still running between the migration and the deploy writes NULL ids, which
// stay valid; an approval refuses such a row instead of guessing its requirement.
export class KeyRecurringAssignmentsByRequirement1748500000057 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "booking"."recurring_booking_schedule_resource_assignments"
        DROP CONSTRAINT IF EXISTS "FK_booking_rbs_resource_assignments_requirement"
    `);
    await queryRunner.query(`
      UPDATE "booking"."recurring_booking_schedule_resource_assignments" a
         SET "requirement_id" = r."id"
        FROM "booking"."recurring_booking_schedules" s
        JOIN "booking"."service_resource_requirements" r
          ON r."tenant_id" = s."tenant_id" AND r."service_id" = s."service_id"
       WHERE a."requirement_id" IS NULL
         AND s."tenant_id" = a."tenant_id" AND s."id" = a."recurring_schedule_id"
         AND r."resource_type" = a."resource_type"
         AND r."selection_mode" = 'CUSTOMER_CHOICE'
         AND NOT EXISTS (
           SELECT 1 FROM "booking"."service_resource_requirements" other
            WHERE other."tenant_id" = r."tenant_id" AND other."service_id" = r."service_id"
              AND other."resource_type" = r."resource_type" AND other."id" <> r."id"
         )
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."recurring_booking_schedule_resource_assignments"
        ADD CONSTRAINT "FK_booking_rbs_resource_assignments_requirement"
        FOREIGN KEY ("tenant_id", "requirement_id")
        REFERENCES "booking"."service_resource_requirements" ("tenant_id", "id")
        ON DELETE SET NULL ("requirement_id") NOT VALID
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."recurring_booking_schedule_resource_assignments"
        VALIDATE CONSTRAINT "FK_booking_rbs_resource_assignments_requirement"
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_booking_rbs_resource_assignments_requirement"
        ON "booking"."recurring_booking_schedule_resource_assignments"
        ("tenant_id", "recurring_schedule_id", "requirement_id")
        WHERE "requirement_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "booking"."UQ_booking_rbs_resource_assignments_requirement"`,
    );
    await queryRunner.query(`
      ALTER TABLE "booking"."recurring_booking_schedule_resource_assignments"
        DROP CONSTRAINT IF EXISTS "FK_booking_rbs_resource_assignments_requirement"
    `);
    // The previous shape: no ON DELETE. Re-adding it fails while a row points at a requirement that
    // no longer exists, which cannot happen here (the SET NULL above cleared those).
    await queryRunner.query(`
      ALTER TABLE "booking"."recurring_booking_schedule_resource_assignments"
        ADD CONSTRAINT "FK_booking_rbs_resource_assignments_requirement"
        FOREIGN KEY ("tenant_id", "requirement_id")
        REFERENCES "booking"."service_resource_requirements" ("tenant_id", "id")
    `);
  }
}
