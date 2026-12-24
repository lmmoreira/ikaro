import { DataSource, EntityManager } from 'typeorm';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { LoyaltyPurgeTable } from '../../domain/loyalty-purge-tables';
import {
  EXPIRY_LOG_DELETE_BATCH_SQL,
  TypeOrmLoyaltyTenantEraserRepository,
} from './typeorm-loyalty-tenant-eraser.repository';

// The adapter only calls `manager.query(sql, params)`; a typed fake of EntityManager or DataSource
// would re-declare their whole surface for nothing.
function managerWith(query: jest.Mock): EntityManager {
  return { query } as unknown as EntityManager;
}

function build(query: jest.Mock): TypeOrmLoyaltyTenantEraserRepository {
  const dataSource = { manager: managerWith(query) } as unknown as DataSource;
  return new TypeOrmLoyaltyTenantEraserRepository(dataSource);
}

describe('TypeOrmLoyaltyTenantEraserRepository', () => {
  it.each(['loyalty_redemptions', 'loyalty_entries', 'loyalty_balances'] as const)(
    'deletes a batch of %s by tenant_id from the loyalty schema inside the active transaction',
    async (table) => {
      const query = jest.fn().mockResolvedValue([{ '?column?': 1 }]);

      const deleted = await runWithEntityManager(managerWith(query), () =>
        build(jest.fn()).deleteBatch('tenant-a', table, 500),
      );

      expect(deleted).toBe(1);
      const [sql, params] = query.mock.calls[0] as [string, unknown[]];
      expect(sql).toContain(`DELETE FROM "loyalty"."${table}"`);
      expect(sql).toContain('"tenant_id" = $1');
      expect(params).toEqual(['tenant-a', 500]);
    },
  );

  it('reaches the expiry log through its entry: a join on the tenant, deleted by ctid with a limit', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }, { '?column?': 1 }]);

    const deleted = await runWithEntityManager(managerWith(query), () =>
      build(jest.fn()).deleteBatch('tenant-a', 'balance_expiry_log', 500),
    );

    expect(deleted).toBe(2);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toBe(EXPIRY_LOG_DELETE_BATCH_SQL);
    expect(sql).toContain('DELETE FROM "loyalty"."balance_expiry_log"');
    expect(sql).toContain('JOIN "loyalty"."loyalty_entries" e ON e."id" = l."entry_id"');
    expect(sql).toContain('e."tenant_id" = $1 LIMIT $2');
    expect(sql).toContain('ctid');
    expect(sql).not.toContain('l."tenant_id"');
    expect(params).toEqual(['tenant-a', 500]);
  });

  it('refuses to delete the expiry log outside a transaction', async () => {
    await expect(
      build(jest.fn()).deleteBatch('tenant-a', 'balance_expiry_log', 10),
    ).rejects.toThrow('must run inside ITransactionManager.run()');
  });

  it('reports a tenant table with rows of the tenant as not empty, reading the tenant only', async () => {
    const query = jest.fn().mockResolvedValue([{ present: true }]);

    await expect(build(query).hasRows('tenant-a', 'loyalty_entries')).resolves.toBe(true);

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('FROM "loyalty"."loyalty_entries" WHERE "tenant_id" = $1');
    expect(params).toEqual(['tenant-a']);
  });

  it('reads the expiry log through its entry and reports a table without rows as empty', async () => {
    const query = jest.fn().mockResolvedValue([{ present: false }]);

    await expect(build(query).hasRows('tenant-a', 'balance_expiry_log')).resolves.toBe(false);

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('JOIN "loyalty"."loyalty_entries" e ON e."id" = l."entry_id"');
    expect(params).toEqual(['tenant-a']);
  });

  it('reads through the active transaction when there is one', async () => {
    const transactional = jest.fn().mockResolvedValue([{ present: true }]);
    const standalone = jest.fn();

    const present = await runWithEntityManager(managerWith(transactional), () =>
      build(standalone).hasRows('tenant-a', 'loyalty_balances'),
    );

    expect(present).toBe(true);
    expect(transactional).toHaveBeenCalledTimes(1);
    expect(standalone).not.toHaveBeenCalled();
  });

  it('refuses a table outside the closed list before building any SQL', async () => {
    const query = jest.fn();
    // A plain string widened to the closed union: the one input the type forbids by design.
    const hostile: string = 'expiry_sweep_state"; DROP TABLE x; --';
    const outside = hostile as LoyaltyPurgeTable;

    await expect(build(query).hasRows('tenant-a', outside)).rejects.toThrow(
      'is not a loyalty table',
    );
    await expect(
      runWithEntityManager(managerWith(query), () =>
        build(query).deleteBatch('tenant-a', outside, 1),
      ),
    ).rejects.toThrow('is not a loyalty table');
    expect(query).not.toHaveBeenCalled();
  });
});
