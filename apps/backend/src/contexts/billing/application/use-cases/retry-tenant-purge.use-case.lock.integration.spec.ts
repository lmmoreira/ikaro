// @tier standard

import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import type { TenantPurgeWorkKey } from '../../../../shared/purge/tenant-purge-work.types';
import {
  createTenantPurgeWorkWorld,
  type TenantPurgeWorkWorld,
} from '../../../../test/utils/tenant-purge-work-world';
import { IllegalPurgeJobTransitionError } from '../../domain/errors/purge.errors';
import { RetryTenantPurgeUseCase } from './retry-tenant-purge.use-case';

const HOUR_MS = 60 * 60 * 1000;
const ROUNDS = 6;

// Lock B-J1 (docs/LOCK_CATALOG.md): two operators retrying one job at the same moment. Both read
// the job as retryable; only the one that holds the row lock may change it, and the other must
// re-read under the lock and find nothing to retry. Without `findByIdForUpdate` both republish.
// The interleaving is the database's, so each scenario repeats over fresh tenants.
describe('RetryTenantPurgeUseCase (integration): lock B-J1 between two retries', () => {
  let world: TenantPurgeWorkWorld;
  let retry: RetryTenantPurgeUseCase;
  const tenants: string[] = [];

  beforeAll(async () => {
    world = await createTenantPurgeWorkWorld();
    retry = world.app.get(RetryTenantPurgeUseCase);
  });

  afterEach(() => {
    world.clock.reset();
  });

  afterAll(async () => {
    await world.ds.query(`DELETE FROM "billing"."operator_audit" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await world.cleanup();
  });

  const seed = async (): Promise<TenantPurgeWorkKey> => {
    const key = await world.seedJob();
    tenants.push(key.tenantId);
    return key;
  };
  const race = (key: TenantPurgeWorkKey) =>
    Promise.allSettled([
      retry.execute({ tenantId: key.tenantId, operator: 'ana', correlationId: uuidv7() }),
      retry.execute({ tenantId: key.tenantId, operator: 'bia', correlationId: uuidv7() }),
    ]);
  const expectOneWinner = async (
    key: TenantPurgeWorkKey,
    results: PromiseSettledResult<unknown>[],
  ) => {
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(loser.reason).toBeInstanceOf(IllegalPurgeJobTransitionError);
    expect(await world.outboxRows(key.tenantId, 'TenantPurgeRequested')).toHaveLength(1);
    const audits = (await world.ds.query(
      `SELECT count(*)::int AS n FROM "billing"."operator_audit" WHERE "tenant_id" = $1`,
      [key.tenantId],
    )) as Array<{ n: number }>;
    expect(audits[0]?.n).toBe(1);
  };

  it(`two simultaneous retries of one FAILED job republish once (${ROUNDS} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const key = await seed();
      await world.txManager.run(async () => {
        const job = await world.jobRepo.findByIdForUpdate(key.tenantId, key.jobId);
        job!.markFailed('[BOOKING] FK_VIOLATION');
        await world.jobRepo.save(job!);
      });

      await expectOneWinner(key, await race(key));
    }
  });

  it.each([
    ['ahead of wall time', HOUR_MS + 1000],
    ['with the clock reset after a later save', 0],
  ])(
    'two simultaneous retries of one stalled job republish once, clock %s',
    async (_name, ahead) => {
      for (let round = 0; round < ROUNDS; round++) {
        const key = await seed();
        world.clock.advanceBy(ahead === 0 ? HOUR_MS * 2 : ahead);
        if (ahead === 0) {
          // Saved while the clock ran two hours ahead, then the clock is back: judged stalled only
          // once an hour has passed again on the reset clock.
          world.clock.reset();
          world.clock.advanceBy(HOUR_MS + 1000);
          await world.ds.query(
            `UPDATE "billing"."tenant_purge_jobs" SET "updated_at" = now() - interval '2 hours' WHERE "tenant_id" = $1`,
            [key.tenantId],
          );
        }

        await expectOneWinner(key, await race(key));
        world.clock.reset();
      }
    },
  );
});
