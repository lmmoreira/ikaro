// @tier critical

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

  // A promise whose resolution the test controls: the specs coordinate on these, never on time.
  const gate = () => {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { open, opened };
  };

  const completionsFor = (key: TenantPurgeWorkKey) =>
    world.outboxRows(key.tenantId, TenantPurgeContextCompleted.name);

  it('concurrent_first_deliveries_create_one_row_and_hold_one_lease', async () => {
    const key = await world.seedJob();
    const held = gate();
    const duplicatesTurnedAway = gate();
    let works = 0;
    let settled = 0;

    // Whichever delivery wins the row lock is the holder; the other two are turned away while it
    // is still working, so it is released only once exactly two have settled.
    const deliveries = [1, 2, 3].map((n) =>
      run(key, async () => {
        works += 1;
        await held.opened;
      }).then((result) => {
        settled += 1;
        if (settled === 2) duplicatesTurnedAway.open();
        return { n, result };
      }),
    );
    await duplicatesTurnedAway.opened;
    expect(works).toBe(1);
    held.open();
    const results = await Promise.all(deliveries);

    expect(results.map((r) => r.result.status).sort()).toEqual(['BUSY', 'BUSY', 'COMPLETED']);
    const rows = (await world.ds.query(
      `SELECT "lease_generation" FROM "shared"."tenant_purge_work" WHERE "tenant_id" = $1`,
      [key.tenantId],
    )) as Array<{ lease_generation: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.lease_generation).toBe('1');
  });

  it('concurrent_deliveries_on_an_existing_row_serialize_on_the_row_lock', async () => {
    const key = await world.seedJob();
    // A first delivery fails and frees its lease: the row now exists, so the creation INSERT no
    // longer orders the next deliveries and only the row lock can.
    await expect(
      run(key, async () => {
        throw new Error('first delivery failed');
      }),
    ).rejects.toThrow('first delivery failed');

    const held = gate();
    const duplicatesTurnedAway = gate();
    let works = 0;
    let settled = 0;
    const deliveries = [1, 2, 3].map(() =>
      run(key, async () => {
        works += 1;
        await held.opened;
      }).then((result) => {
        settled += 1;
        if (settled === 2) duplicatesTurnedAway.open();
        return result;
      }),
    );
    await duplicatesTurnedAway.opened;
    expect(works).toBe(1);
    held.open();
    const results = await Promise.all(deliveries);

    expect(results.map((r) => r.status).sort()).toEqual(['BUSY', 'BUSY', 'COMPLETED']);
    expect((await world.workRow(key))?.lease_generation).toBe('2');
  });

  it('parallel_duplicates_cannot_hold_two_leases: a busy duplicate never runs the work or publishes', async () => {
    const key = await world.seedJob();
    const started = gate();
    const held = gate();
    const first = run(key, async () => {
      started.open();
      await held.opened;
    });
    await started.opened;

    const duplicate = await run(key, async () => {
      throw new Error('a second holder must not run');
    });
    held.open();
    await first;

    expect(duplicate).toEqual({ status: 'BUSY' });
    expect(await completionsFor(key)).toHaveLength(1);
  });

  it('an_incomplete_claim_never_becomes_success: a holder that never finishes leaves duplicates BUSY and no completion', async () => {
    const key = await world.seedJob();
    const started = gate();
    const held = gate();
    const stuck = run(key, async () => {
      started.open();
      await held.opened;
    });
    await started.opened;

    await expect(run(key, async () => undefined)).resolves.toEqual({ status: 'BUSY' });
    expect(await completionsFor(key)).toHaveLength(0);
    expect((await world.workRow(key))?.completed_at).toBeNull();
    held.open();
    await stuck;
  });

  it('an_expired_lease_is_taken_over_and_the_stale_generation_is_rejected', async () => {
    const key = await world.seedJob();
    const staleStarted = gate();
    const staleResume = gate();
    const freshSaved = gate();
    const freshResume = gate();
    const stale = run(key, async (session) => {
      staleStarted.open();
      await staleResume.opened;
      // The stale holder's next durable step runs while the new holder owns the lease.
      await session.saveCheckpoint({ cursor: 'stale' });
    });
    await staleStarted.opened;

    world.clock.advanceBy(PURGE_LEASE_TTL_MS + 1000);
    const takeover = run(key, async (session) => {
      await session.saveCheckpoint({ cursor: 'fresh' });
      freshSaved.open();
      await freshResume.opened;
    });
    await freshSaved.opened;
    staleResume.open();

    await expect(stale).resolves.toEqual({ status: 'LEASE_LOST' });
    expect((await world.workRow(key))?.checkpoint).toEqual({ cursor: 'fresh' });
    freshResume.open();
    await expect(takeover).resolves.toEqual({ status: 'COMPLETED' });
    expect((await world.workRow(key))?.lease_generation).toBe('2');
    expect(await completionsFor(key)).toHaveLength(1);
  });
});
