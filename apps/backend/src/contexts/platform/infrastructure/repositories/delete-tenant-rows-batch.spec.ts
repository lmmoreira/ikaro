import { EntityManager } from 'typeorm';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { deleteTenantRowsBatch } from './delete-tenant-rows-batch';

// deleteTenantRowsBatch only calls `manager.query(sql, params)`; a typed fake of EntityManager
// would re-declare its whole surface for nothing.
function managerWith(query: jest.Mock): EntityManager {
  return { query } as unknown as EntityManager;
}

describe('deleteTenantRowsBatch', () => {
  it('throws outside a transaction: the rows and the purge progress must commit together', async () => {
    await expect(deleteTenantRowsBatch('chatbot_messages', 'tenant-a', 500)).rejects.toThrow(
      'must run inside ITransactionManager.run()',
    );
  });

  it('deletes at most `limit` rows of the one tenant and returns the number of rows removed', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }, { '?column?': 1 }]);
    const manager = managerWith(query);

    const deleted = await runWithEntityManager(manager, () =>
      deleteTenantRowsBatch('lead_form_answers', 'tenant-a', 2),
    );

    expect(deleted).toBe(2);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('DELETE FROM "platform"."lead_form_answers"');
    expect(sql).toContain('"tenant_id" = $1 LIMIT $2');
    expect(params).toEqual(['tenant-a', 2]);
  });

  it('reads the count from the [rows, rowCount] shape a transactional manager can return', async () => {
    const query = jest.fn().mockResolvedValue([[{ '?column?': 1 }], 1]);
    const manager = managerWith(query);

    await expect(
      runWithEntityManager(manager, () => deleteTenantRowsBatch('hotsite_configs', 't', 5)),
    ).resolves.toBe(1);
  });
});
