import { DataSource, EntityManager } from 'typeorm';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { BILLING_PURGE_TABLES, type BillingPurgeTable } from '../../domain/billing-purge-tables';
import { TypeOrmBillingTenantEraserRepository } from './typeorm-billing-tenant-eraser.repository';

// The adapter only calls `manager.query(sql, params)`; a typed fake of EntityManager or DataSource
// would re-declare their whole surface for nothing.
function managerWith(query: jest.Mock): EntityManager {
  return { query } as unknown as EntityManager;
}

function build(query: jest.Mock): TypeOrmBillingTenantEraserRepository {
  const dataSource = { manager: managerWith(query) } as unknown as DataSource;
  return new TypeOrmBillingTenantEraserRepository(dataSource);
}

async function sqlOf(table: BillingPurgeTable): Promise<{ sql: string; params: unknown[] }> {
  const query = jest.fn().mockResolvedValue([]);
  await runWithEntityManager(managerWith(query), () =>
    build(jest.fn()).eraseBatch('tenant-a', table, 500),
  );
  const [sql, params] = query.mock.calls[0] as [string, unknown[]];
  return { sql, params };
}

describe('TypeOrmBillingTenantEraserRepository', () => {
  it.each(BILLING_PURGE_TABLES)(
    "changes only the tenant's rows of %s, with the tenant and the limit as the only parameters",
    async (table) => {
      const { sql, params } = await sqlOf(table);

      expect(sql).toContain(`"billing"."${table}"`);
      expect(sql).toContain('"tenant_id" = $1');
      expect(sql).toContain('LIMIT $2');
      expect(params).toEqual(['tenant-a', 500]);
    },
  );

  it('deletes the signup registration and updates nothing else', async () => {
    const { sql } = await sqlOf('signup_registrations');

    expect(sql).toContain('DELETE FROM "billing"."signup_registrations"');
  });

  it('anonymises exactly the personal columns of the account and leaves the provider ids and terms version', async () => {
    const { sql } = await sqlOf('billing_accounts');

    expect(sql).toContain('UPDATE "billing"."billing_accounts"');
    for (const column of [
      'tax_id_type',
      'tax_id',
      'legal_name',
      'billing_email',
      'address',
      'auto_billing_label',
      'terms_accepted_by',
    ]) {
      expect(sql).toContain(`"${column}" = NULL`);
    }
    for (const kept of ['provider_customer_id', 'terms_version', 'auto_billing_status']) {
      expect(sql).not.toContain(`"${kept}" = `);
    }
  });

  it('canonicalises the DELETE_TENANT row to the fixed reason code and blanks every other payload', async () => {
    const { sql } = await sqlOf('operator_audit');

    expect(sql).toContain(`WHEN "action" = 'DELETE_TENANT'`);
    expect(sql).toContain(`jsonb_build_object('reason', 'OPERATOR_REQUEST')`);
    expect(sql).toContain(`'{}'::jsonb`);
    expect(sql).toContain('"payload" IS DISTINCT FROM');
  });

  it('scrubs the three charge links in the id order the PROVIDER step locks them in and bumps the version', async () => {
    const { sql } = await sqlOf('charges');

    expect(sql).toContain('ORDER BY "id" LIMIT $2 FOR UPDATE');
    expect(sql).toContain('"payment_url" = NULL');
    expect(sql).toContain('"payment_url_expires_at" = NULL');
    expect(sql).toContain('"receipt_url" = NULL');
    expect(sql).toContain('"version" = c."version" + 1');
    expect(sql).not.toMatch(/"(status|amount_minor|provider_charge_id|paid_at)" = /);
  });

  it('returns the number of rows the statement changed, in either driver result shape', async () => {
    const flat = jest.fn().mockResolvedValue([{ '?column?': 1 }, { '?column?': 1 }]);
    const pair = jest.fn().mockResolvedValue([[{ '?column?': 1 }], 1]);

    await expect(
      runWithEntityManager(managerWith(flat), () =>
        build(jest.fn()).eraseBatch('tenant-a', 'charges', 500),
      ),
    ).resolves.toBe(2);
    await expect(
      runWithEntityManager(managerWith(pair), () =>
        build(jest.fn()).eraseBatch('tenant-a', 'charges', 500),
      ),
    ).resolves.toBe(1);
  });

  it('refuses to run a batch outside a transaction', async () => {
    const query = jest.fn();

    await expect(build(query).eraseBatch('tenant-a', 'charges', 1)).rejects.toThrow(
      'must run inside ITransactionManager.run()',
    );
    expect(query).not.toHaveBeenCalled();
  });

  it.each(BILLING_PURGE_TABLES)(
    'asks whether %s still has rows that need work, reading the tenant only',
    async (table) => {
      const query = jest.fn().mockResolvedValue([{ present: true }]);

      await expect(build(query).hasPendingWork('tenant-a', table)).resolves.toBe(true);

      const [sql, params] = query.mock.calls[0] as [string, unknown[]];
      expect(sql).toContain(`FROM "billing"."${table}"`);
      expect(sql).toContain('"tenant_id" = $1');
      expect(params).toEqual(['tenant-a']);
    },
  );

  it('reports a target with nothing left as not pending', async () => {
    const query = jest.fn().mockResolvedValue([{ present: false }]);

    await expect(build(query).hasPendingWork('tenant-a', 'charges')).resolves.toBe(false);
  });

  it('reads through the active transaction when there is one', async () => {
    const transactional = jest.fn().mockResolvedValue([{ present: true }]);
    const standalone = jest.fn();

    const present = await runWithEntityManager(managerWith(transactional), () =>
      build(standalone).hasPendingWork('tenant-a', 'charges'),
    );

    expect(present).toBe(true);
    expect(transactional).toHaveBeenCalledTimes(1);
    expect(standalone).not.toHaveBeenCalled();
  });

  it('refuses a table outside the closed list before building any SQL', async () => {
    const query = jest.fn();
    // A plain string widened to the closed union: the one input the type forbids by design.
    const hostile: string = 'charges"; DROP TABLE x; --';
    const outside = hostile as BillingPurgeTable;

    await expect(build(query).hasPendingWork('tenant-a', outside)).rejects.toThrow(
      'is not a billing table',
    );
    await expect(
      runWithEntityManager(managerWith(query), () =>
        build(query).eraseBatch('tenant-a', outside, 1),
      ),
    ).rejects.toThrow('is not a billing table');
    expect(query).not.toHaveBeenCalled();
  });
});
