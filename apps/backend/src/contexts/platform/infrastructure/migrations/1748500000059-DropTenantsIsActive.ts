import { MigrationInterface, QueryRunner } from 'typeorm';

// M27-S03e: a tenant is no longer "deactivated". The operator "Desativar" action (UC-148) was
// dropped, so nothing ever wrote `is_active = false` and the only state that ends a tenant's access
// is a Billing suspension. Every row is `true` (the column is `NOT NULL DEFAULT true` and no code
// path set it to `false`), so dropping it loses no information. A contract step: it runs together
// with the code that stopped reading the column (the entity no longer maps it), so the previous
// revision, which still selects it, fails during the rollout window; nothing is in production yet.
//
// `down()` restores the column with its original definition, every row `true`.
export class DropTenantsIsActive1748500000059 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "platform"."tenants" DROP COLUMN "is_active"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "platform"."tenants" ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true`,
    );
  }
}
