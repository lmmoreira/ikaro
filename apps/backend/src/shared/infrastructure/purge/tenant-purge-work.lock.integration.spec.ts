import { TenantPurgeContextCompleted } from '../../purge/events/tenant-purge-context-completed.event';
import { PURGE_LEASE_TTL_MS } from '../../purge/tenant-purge-kit.constants';
import type {
  ExecuteTenantPurgeWorkInput,
  TenantPurgeWorkKey,
} from '../../purge/tenant-purge-work.types';
import {
  createTenantPurgeWorkWorld,
  type TenantPurgeWorkWorld,
} from '../../../test/utils/tenant-purge-work-world';

// Lock P-K1 (docs/LOCK_CATALOG.md): the work row of one (tenant, job, participant). Concurrent
// deliveries of the same participant serialize on the row, and only one of them holds the lease.
describe('tenant purge work row (integration): lock P-K1', () => {
  let world: TenantPurgeWorkWorld;

  beforeAll(async () => {
    world = await createTenantPurgeWorkWorld();
  });

  afterAll(async () => {
    await world.cleanup();
  });

  afterEach(() => {
    world.clock.reset();
  });

  const run = (key: TenantPurgeWorkKey, work: ExecuteTenantPurgeWorkInput['work']) =>
    world.service.execute({
      ...key,
      correlationId: 'corr-lock',
      phase: { kind: 'REQUESTED', reason: 'OPERATOR_REQUEST' },
      work,
    });

  const gate = () => {
    let release!: () => void;
    const opened = new Promise<void>((resolve) => (release = resolve));
    return { release, opened };
  };

  it('concurrent_first_deliveries_create_one_row_and_hold_one_lease', async () => {
    const key = await world.seedJob();
    const held = gate();
    let works = 0;
    const work = async () => {
      works += 1;
      await held.opened;
    };

    // Whichever delivery wins the row lock is the holder; the other two must be turned away
    // while it is still working, so wait for exactly two to settle before releasing it.
    const settled: string[] = [];
    const deliveries = [1, 2, 3].map((n) =>
      run(key, work).then((result) => {
        settled.push(`${n}:${result.status}`);
        return result;
      }),
    );
    for (let attempt = 0; attempt < 250 && settled.length < 2; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(settled.map((entry) => entry.split(':')[1])).toEqual(['BUSY', 'BUSY']);
    held.release();
    const results = await Promise.all(deliveries);

    expect(works).toBe(1);
    expect(results.map((r) => r.status).sort()).toEqual(['BUSY', 'BUSY', 'COMPLETED']);
    const rows = (await world.ds.query(
      `SELECT "lease_generation" FROM "shared"."tenant_purge_work" WHERE "tenant_id" = $1`,
      [key.tenantId],
    )) as Array<{ lease_generation: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.lease_generation).toBe('1');
  });

  it('parallel_duplicates_cannot_hold_two_leases: a busy duplicate never runs the work or publishes', async () => {
    const key = await world.seedJob();
    const held = gate();
    const first = run(key, async () => {
      await held.opened;
    });
    await waitUntilLeased(key);

    const duplicate = await run(key, async () => {
      throw new Error('a second holder must not run');
    });
    held.release();
    await first;

    expect(duplicate).toEqual({ status: 'BUSY' });
    expect(await completionsFor(key)).toHaveLength(1);
  });

  it('an_incomplete_claim_never_becomes_success: a holder that never finishes leaves duplicates BUSY and no completion', async () => {
    const key = await world.seedJob();
    const held = gate();
    const stuck = run(key, async () => {
      await held.opened;
    });
    await waitUntilLeased(key);

    await expect(run(key, async () => undefined)).resolves.toEqual({ status: 'BUSY' });
    expect(await completionsFor(key)).toHaveLength(0);
    expect((await world.workRow(key))?.completed_at).toBeNull();
    held.release();
    await stuck;
  });

  it('an_expired_lease_is_taken_over_and_the_stale_generation_is_rejected', async () => {
    const key = await world.seedJob();
    const staleGate = gate();
    const takeoverGate = gate();
    const stale = run(key, async (session) => {
      await staleGate.opened;
      // The stale holder's next durable step runs while the new holder still owns the lease.
      await session.saveCheckpoint({ cursor: 'stale' });
    });
    await waitUntilLeased(key, 1);

    world.clock.advanceBy(PURGE_LEASE_TTL_MS + 1000);
    const takeover = run(key, async (session) => {
      await session.saveCheckpoint({ cursor: 'fresh' });
      await takeoverGate.opened;
    });
    await waitUntilLeased(key, 2);
    staleGate.release();

    await expect(stale).resolves.toEqual({ status: 'LEASE_LOST' });
    expect((await world.workRow(key))?.checkpoint).toEqual({ cursor: 'fresh' });
    takeoverGate.release();
    await expect(takeover).resolves.toEqual({ status: 'COMPLETED' });
    expect((await world.workRow(key))?.lease_generation).toBe('2');
    expect(await completionsFor(key)).toHaveLength(1);
  });

  async function waitUntilLeased(key: TenantPurgeWorkKey, generation = 1): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt++) {
      const row = await world.workRow(key);
      if (row && Number(row['lease_generation']) >= generation) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('the first holder never took its lease');
  }

  function completionsFor(key: TenantPurgeWorkKey) {
    return world.outboxRows(key.tenantId, TenantPurgeContextCompleted.name);
  }
});
