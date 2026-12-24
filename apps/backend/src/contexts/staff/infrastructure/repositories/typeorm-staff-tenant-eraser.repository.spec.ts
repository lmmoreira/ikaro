import { DataSource, EntityManager } from 'typeorm';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { StaffPurgeTable } from '../../domain/staff-purge-tables';
import { TypeOrmStaffTenantEraserRepository } from './typeorm-staff-tenant-eraser.repository';

// The adapter only calls `manager.query(sql, params)`; a typed fake of EntityManager or DataSource
// would re-declare their whole surface for nothing.
function managerWith(query: jest.Mock): EntityManager {
  return { query } as unknown as EntityManager;
}

function build(query: jest.Mock): TypeOrmStaffTenantEraserRepository {
  const dataSource = { manager: managerWith(query) } as unknown as DataSource;
  return new TypeOrmStaffTenantEraserRepository(dataSource);
}

describe('TypeOrmStaffTenantEraserRepository', () => {
  it('deletes a batch of one tenant from the staff schema inside the active transaction', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }]);

    const deleted = await runWithEntityManager(managerWith(query), () =>
      build(jest.fn()).deleteBatch('tenant-a', 'staff', 500),
    );

    expect(deleted).toBe(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('DELETE FROM "staff"."staff"');
    expect(params).toEqual(['tenant-a', 500]);
  });

  it('reports a table with rows of the tenant as not empty, reading the tenant only', async () => {
    const query = jest.fn().mockResolvedValue([{ present: true }]);

    await expect(build(query).hasRows('tenant-a', 'staff')).resolves.toBe(true);

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('FROM "staff"."staff" WHERE "tenant_id" = $1');
    expect(params).toEqual(['tenant-a']);
  });

  it('reports a table without rows of the tenant as empty', async () => {
    const query = jest.fn().mockResolvedValue([{ present: false }]);

    await expect(build(query).hasRows('tenant-a', 'staff')).resolves.toBe(false);
  });

  it('reads through the active transaction when there is one', async () => {
    const transactional = jest.fn().mockResolvedValue([{ present: true }]);
    const standalone = jest.fn();

    const present = await runWithEntityManager(managerWith(transactional), () =>
      build(standalone).hasRows('tenant-a', 'staff'),
    );

    expect(present).toBe(true);
    expect(transactional).toHaveBeenCalledTimes(1);
    expect(standalone).not.toHaveBeenCalled();
  });

  it('refuses a table outside the closed list before building any SQL', async () => {
    const query = jest.fn();
    // A plain string widened to the closed union: the one input the type forbids by design.
    const hostile: string = 'staff"; DROP TABLE x; --';
    const outside = hostile as StaffPurgeTable;

    await expect(build(query).hasRows('tenant-a', outside)).rejects.toThrow('is not a staff table');
    await expect(
      runWithEntityManager(managerWith(query), () =>
        build(query).deleteBatch('tenant-a', outside, 1),
      ),
    ).rejects.toThrow('is not a staff table');
    expect(query).not.toHaveBeenCalled();
  });
});
