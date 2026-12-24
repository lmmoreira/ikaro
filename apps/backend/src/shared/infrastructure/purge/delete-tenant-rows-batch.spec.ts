import { EntityManager } from 'typeorm';
import { runWithEntityManager } from '../transaction-context';
import { deleteReturningBatch, deleteTenantRowsBatch } from './delete-tenant-rows-batch';

// deleteTenantRowsBatch only calls `manager.query(sql, params)`; a typed fake of EntityManager
// would re-declare its whole surface for nothing.
function managerWith(query: jest.Mock): EntityManager {
  return { query } as unknown as EntityManager;
}

describe('deleteTenantRowsBatch (shared)', () => {
  it('throws outside a transaction: the rows and the purge progress must commit together', async () => {
    await expect(deleteTenantRowsBatch('booking', 'bookings', 'tenant-a', 500)).rejects.toThrow(
      'must run inside ITransactionManager.run()',
    );
  });

  it('deletes at most `limit` rows of the one tenant from the given schema', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }, { '?column?': 1 }]);

    const deleted = await runWithEntityManager(managerWith(query), () =>
      deleteTenantRowsBatch('booking', 'booking_lines', 'tenant-a', 2),
    );

    expect(deleted).toBe(2);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('DELETE FROM "booking"."booking_lines"');
    expect(sql).toContain('"tenant_id" = $1 LIMIT $2');
    expect(params).toEqual(['tenant-a', 2]);
  });

  it('reads the count from the [rows, rowCount] shape a transactional manager can return', async () => {
    const query = jest.fn().mockResolvedValue([[{ '?column?': 1 }], 1]);

    await expect(
      runWithEntityManager(managerWith(query), () =>
        deleteTenantRowsBatch('platform', 'hotsite_configs', 't', 5),
      ),
    ).resolves.toBe(1);
  });

  it.each([
    ['schema', 'booking"; DROP TABLE x; --', 'bookings'],
    ['schema', 'Booking', 'bookings'],
    ['table', 'booking', 'bookings"; DROP TABLE x; --'],
    ['table', 'booking', 'Bookings'],
    ['table', 'booking', ''],
    ['table', 'booking', '1bookings'],
  ])(
    'rejects a %s name that is not lowercase snake case (%s, %s)',
    async (_kind, schema, table) => {
      const query = jest.fn();

      await expect(
        runWithEntityManager(managerWith(query), () =>
          deleteTenantRowsBatch(schema, table, 'tenant-a', 5),
        ),
      ).rejects.toThrow('is not a lowercase snake-case identifier');
      expect(query).not.toHaveBeenCalled();
    },
  );
});

describe('deleteReturningBatch (shared)', () => {
  it('throws outside a transaction, naming the target', async () => {
    await expect(
      deleteReturningBatch('"loyalty"."balance_expiry_log"', 'DELETE …', []),
    ).rejects.toThrow(
      'Purging "loyalty"."balance_expiry_log" must run inside ITransactionManager.run()',
    );
  });

  it('runs the statement with its parameters on the active transaction and counts the flat rows', async () => {
    const query = jest
      .fn()
      .mockResolvedValue([{ '?column?': 1 }, { '?column?': 1 }, { '?column?': 1 }]);

    const deleted = await runWithEntityManager(managerWith(query), () =>
      deleteReturningBatch('"s"."t"', 'DELETE x', ['a', 3]),
    );

    expect(deleted).toBe(3);
    expect(query).toHaveBeenCalledWith('DELETE x', ['a', 3]);
  });

  it('counts the rows of the [rows, rowCount] shape a transactional manager can return', async () => {
    const query = jest.fn().mockResolvedValue([[{ '?column?': 1 }, { '?column?': 1 }], 2]);

    const deleted = await runWithEntityManager(managerWith(query), () =>
      deleteReturningBatch('"s"."t"', 'DELETE x', []),
    );

    expect(deleted).toBe(2);
  });
});
