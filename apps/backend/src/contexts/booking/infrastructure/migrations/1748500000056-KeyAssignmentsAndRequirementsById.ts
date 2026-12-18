import { MigrationInterface, QueryRunner } from 'typeorm';

const NIL_UUID = '00000000-0000-0000-0000-000000000000';

// TD72 Story 1 — a service (or a leg) may hold several requirements of one resource type, and a
// booking records which requirement each of its assignment rows filled.
//
// 1. Backfill `booking_line_resource_assignments.requirement_id` for the rows written before the
//    column was filled. While a service held at most one requirement per type (the unique
//    constraints dropped below), (service, leg, type) named exactly one requirement, so it names
//    it now. A row whose requirement no longer exists stays NULL and keeps resolving by type.
//    This runs BEFORE the constraints go, so the match can only ever be one row.
// 2. Replace the null-safe unique index of the assignment table with one that includes the
//    requirement: the same resource may fill two requirements of one line at the same leg and
//    position. A NULL requirement is folded to the nil uuid, as the other columns fold to -1.
// 3. Drop the unique-by-type constraints of both requirement tables; the domain's duplicate-type
//    rule stays the gate until Story 4 opens the editor. (tenant_id, id) uniqueness is untouched.
//    Each constraint's index also served the read of a service's requirements, so a plain index
//    on (tenant_id, parent, position) takes over: the order every read uses since Story 0.
//
// Rollout: migrations run before the new revision deploys, and the previous revision names the old
// five-expression index in its `ON CONFLICT`, so its assignment writes fail between the migration
// and the deploy (and on a rollback to it). Accepted: only staging has a database, and the window
// is a few minutes (owner's decision on TD72 Story 1's review).
export class KeyAssignmentsAndRequirementsById1748500000056 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "booking"."booking_line_resource_assignments" a
         SET "requirement_id" = r."id"
        FROM "booking"."booking_lines" bl
        JOIN "booking"."service_resource_requirements" r
          ON r."tenant_id" = bl."tenant_id" AND r."service_id" = bl."service_id"
       WHERE a."requirement_id" IS NULL
         AND a."leg_index" IS NULL
         AND bl."tenant_id" = a."tenant_id" AND bl."line_id" = a."booking_line_id"
         AND r."resource_type" = a."resource_type"
    `);
    await queryRunner.query(`
      UPDATE "booking"."booking_line_resource_assignments" a
         SET "requirement_id" = lr."id"
        FROM "booking"."booking_lines" bl
        JOIN "booking"."service_legs" l
          ON l."tenant_id" = bl."tenant_id" AND l."service_id" = bl."service_id"
        JOIN "booking"."service_leg_resource_requirements" lr
          ON lr."tenant_id" = l."tenant_id" AND lr."leg_id" = l."id"
       WHERE a."requirement_id" IS NULL
         AND a."leg_index" IS NOT NULL
         AND bl."tenant_id" = a."tenant_id" AND bl."line_id" = a."booking_line_id"
         AND l."leg_index" = a."leg_index"
         AND lr."resource_type" = a."resource_type"
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "booking"."UQ_booking_bkg_line_res_assign_null_safe"`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_booking_bkg_line_res_assign_null_safe"
        ON "booking"."booking_line_resource_assignments"
        ("tenant_id", "booking_line_id", "resource_id", COALESCE("leg_index", -1),
         COALESCE("quantity_position", -1), COALESCE("requirement_id", '${NIL_UUID}'::uuid))
    `);

    await queryRunner.query(`
      ALTER TABLE "booking"."service_resource_requirements"
        DROP CONSTRAINT IF EXISTS "UQ_service_resource_requirements_tenant_service_type"
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."service_leg_resource_requirements"
        DROP CONSTRAINT IF EXISTS "UQ_service_leg_resource_requirements_tenant_leg_type"
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_service_resource_requirements_tenant_service_position"
        ON "booking"."service_resource_requirements" ("tenant_id", "service_id", "position")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_service_leg_resource_requirements_tenant_leg_position"
        ON "booking"."service_leg_resource_requirements" ("tenant_id", "leg_id", "position")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "booking"."IDX_service_leg_resource_requirements_tenant_leg_position"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "booking"."IDX_service_resource_requirements_tenant_service_position"`,
    );
    // Restoring the unique-by-type constraints, or the narrower assignment index, fails while a
    // service holds two requirements of one type or one resource fills two requirements of a line,
    // and that is the correct outcome: the data no longer fits the old shape.
    await queryRunner.query(`
      ALTER TABLE "booking"."service_leg_resource_requirements"
        ADD CONSTRAINT "UQ_service_leg_resource_requirements_tenant_leg_type"
        UNIQUE ("tenant_id", "leg_id", "resource_type")
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."service_resource_requirements"
        ADD CONSTRAINT "UQ_service_resource_requirements_tenant_service_type"
        UNIQUE ("tenant_id", "service_id", "resource_type")
    `);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "booking"."UQ_booking_bkg_line_res_assign_null_safe"`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_booking_bkg_line_res_assign_null_safe"
        ON "booking"."booking_line_resource_assignments"
        ("tenant_id", "booking_line_id", "resource_id", COALESCE("leg_index", -1), COALESCE("quantity_position", -1))
    `);
  }
}
