import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPE_RANK_SQL = `CASE "resource_type"
  WHEN 'LOCATION' THEN 1 WHEN 'STAFF' THEN 2 WHEN 'ROOM' THEN 3 WHEN 'EQUIPMENT' THEN 4 ELSE 5 END`;

// TD72 Story 0 — expand only. A requirement gets an optional tenant-entered `label` and a persisted
// `position`; the unique-by-type constraints stay, so nothing changes for a service yet.
//
// - `label` is NULL (no backfill, no NOT NULL): an app revision that does not know the column keeps
//   inserting rows, and a requirement without a label shows its type alone.
// - `position` is NOT NULL DEFAULT 0 for the same reason (a constant default is metadata-only on
//   PostgreSQL 11+, no rewrite). Existing rows are numbered per service (per leg) by a fixed type
//   rank, then id, because the order they were read in so far was undefined (no ORDER BY).
//   Reads order by (position, id), so a row an old revision inserts with 0 still sorts stably.
// - `booking_line_resource_assignments.requirement_id` is a plain nullable snapshot with no FK: a
//   requirement is edited and deleted, and an old assignment must keep rendering. Historical rows
//   stay NULL and keep resolving by type.
// Plain ADD COLUMN only: no CHECK on a live table (docs/ANTI_PATTERNS.md), so no NOT VALID split.
export class AddRequirementIdentityColumns1748500000055 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "booking"."service_resource_requirements"
        ADD COLUMN IF NOT EXISTS "label" VARCHAR(80) NULL,
        ADD COLUMN IF NOT EXISTS "position" INTEGER NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."service_leg_resource_requirements"
        ADD COLUMN IF NOT EXISTS "label" VARCHAR(80) NULL,
        ADD COLUMN IF NOT EXISTS "position" INTEGER NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."booking_line_resource_assignments"
        ADD COLUMN IF NOT EXISTS "requirement_id" UUID NULL
    `);
    await queryRunner.query(`
      UPDATE "booking"."service_resource_requirements" r
         SET "position" = ranked.pos
        FROM (
          SELECT "id", ROW_NUMBER() OVER (
                   PARTITION BY "tenant_id", "service_id"
                   ORDER BY ${TYPE_RANK_SQL}, "id") - 1 AS pos
            FROM "booking"."service_resource_requirements"
        ) ranked
       WHERE r."id" = ranked."id"
    `);
    await queryRunner.query(`
      UPDATE "booking"."service_leg_resource_requirements" r
         SET "position" = ranked.pos
        FROM (
          SELECT "id", ROW_NUMBER() OVER (
                   PARTITION BY "tenant_id", "leg_id"
                   ORDER BY ${TYPE_RANK_SQL}, "id") - 1 AS pos
            FROM "booking"."service_leg_resource_requirements"
        ) ranked
       WHERE r."id" = ranked."id"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "booking"."booking_line_resource_assignments" DROP COLUMN IF EXISTS "requirement_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."service_leg_resource_requirements"
        DROP COLUMN IF EXISTS "position", DROP COLUMN IF EXISTS "label"
    `);
    await queryRunner.query(`
      ALTER TABLE "booking"."service_resource_requirements"
        DROP COLUMN IF EXISTS "position", DROP COLUMN IF EXISTS "label"
    `);
  }
}
