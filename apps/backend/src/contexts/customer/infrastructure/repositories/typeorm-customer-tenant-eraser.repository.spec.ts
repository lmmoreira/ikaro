import { DataSource, EntityManager } from 'typeorm';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { CustomerPurgeTable } from '../../domain/customer-purge-tables';
import { TypeOrmCustomerTenantEraserRepository } from './typeorm-customer-tenant-eraser.repository';

// The adapter only calls `manager.query(sql, params)`; a typed fake of EntityManager or DataSource
// would re-declare their whole surface for nothing.
function managerWith(query: jest.Mock): EntityManager {
  return { query } as unknown as EntityManager;
}

function build(query: jest.Mock): TypeOrmCustomerTenantEraserRepository {
  const dataSource = { manager: managerWith(query) } as unknown as DataSource;
  return new TypeOrmCustomerTenantEraserRepository(dataSource);
}

describe('TypeOrmCustomerTenantEraserRepository', () => {
  it('deletes a batch of one tenant from the customer schema inside the active transaction', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }]);

    const deleted = await runWithEntityManager(managerWith(query), () =>
      build(jest.fn()).deleteBatch('tenant-a', 'customers', 500),
    );

    expect(deleted).toBe(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('DELETE FROM "customer"."customers"');
    expect(params).toEqual(['tenant-a', 500]);
  });

  it('reports a table with rows of the tenant as not empty, reading the tenant only', async () => {
    const query = jest.fn().mockResolvedValue([{ present: true }]);

    await expect(build(query).hasRows('tenant-a', 'customers')).resolves.toBe(true);

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('FROM "customer"."customers" WHERE "tenant_id" = $1');
    expect(params).toEqual(['tenant-a']);
  });

  it('reports a table without rows of the tenant as empty', async () => {
    const query = jest.fn().mockResolvedValue([{ present: false }]);

    await expect(build(query).hasRows('tenant-a', 'customers')).resolves.toBe(false);
  });

  it('reads through the active transaction when there is one', async () => {
    const transactional = jest.fn().mockResolvedValue([{ present: true }]);
    const standalone = jest.fn();

    const present = await runWithEntityManager(managerWith(transactional), () =>
      build(standalone).hasRows('tenant-a', 'customers'),
    );

    expect(present).toBe(true);
    expect(transactional).toHaveBeenCalledTimes(1);
    expect(standalone).not.toHaveBeenCalled();
  });

  it('refuses a table outside the closed list before building any SQL', async () => {
    const query = jest.fn();
    // A plain string widened to the closed union: the one input the type forbids by design.
    const hostile: string = 'customers"; DROP TABLE x; --';
    const outside = hostile as CustomerPurgeTable;

    await expect(build(query).hasRows('tenant-a', outside)).rejects.toThrow(
      'is not a customer table',
    );
    await expect(
      runWithEntityManager(managerWith(query), () =>
        build(query).deleteBatch('tenant-a', outside, 1),
      ),
    ).rejects.toThrow('is not a customer table');
    expect(query).not.toHaveBeenCalled();
  });
});
