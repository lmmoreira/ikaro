import {
  createTenantPurgeWorkWorld,
  type TenantPurgeWorkWorld,
} from '../../test/utils/tenant-purge-work-world';
import { TenantPurgeContextCompleted } from './events/tenant-purge-context-completed.event';
import { TenantPurgeRequested } from './events/tenant-purge-requested.event';
import { PURGE_TIME_BUDGET_MS } from './tenant-purge-kit.constants';
import type { ExecuteTenantPurgeWorkInput, TenantPurgeWorkKey } from './tenant-purge-work.types';

const TABLE = 'purge_kit_probe_service';

describe('TenantPurgeWorkService (integration)', () => {
  let world: TenantPurgeWorkWorld;
  const probe = () => world.probe(TABLE);

  beforeAll(async () => {
    world = await createTenantPurgeWorkWorld();
    await probe().create();
  });

  afterAll(async () => {
    await probe().drop();
    await world.cleanup();
  });

  afterEach(() => {
    world.clock.reset();
  });

  const run = (
    key: TenantPurgeWorkKey,
    work: ExecuteTenantPurgeWorkInput['work'],
    correlationId = 'corr-int',
  ) =>
    world.service.execute({
      ...key,
      correlationId,
      phase: { kind: 'REQUESTED', reason: 'OPERATOR_REQUEST' },
      work,
    });

  // Deletes at most `step` rows per batch (the kit's own limit is larger) so a table takes several batches.
  const eraseProbe =
    (key: TenantPurgeWorkKey, step: number) =>
    async (session: Parameters<ExecuteTenantPurgeWorkInput['work']>[0]): Promise<void> => {
      await session.eraseTable('probe', (limit) =>
        probe().deleteBatch(key.tenantId, Math.min(limit, step)),
      );
    };

  const completions = (key: TenantPurgeWorkKey) =>
    world.outboxRows(key.tenantId, TenantPurgeContextCompleted.name);
  const continuations = (key: TenantPurgeWorkKey) =>
    world.outboxRows(key.tenantId, TenantPurgeRequested.name);
  const dataOf = (row: { payload: Record<string, unknown> }) =>
    row.payload['data'] as Record<string, unknown>;

  it('crash_after_a_committed_batch_resumes_at_the_checkpoint_without_double_counting', async () => {
    const key = await world.seedJob();
    await probe().seed(key.tenantId, 25);

    let batches = 0;
    await expect(
      run(key, async (session) => {
        await session.eraseTable('probe', async (limit) => {
          if (batches === 2) throw new Error('process died');
          batches += 1;
          return probe().deleteBatch(key.tenantId, Math.min(limit, 10));
        });
      }),
    ).rejects.toThrow('process died');
    expect(await probe().count(key.tenantId)).toBe(5);
    expect((await world.workRow(key))?.counts).toEqual({ probe: 20 });

    await expect(run(key, eraseProbe(key, 10))).resolves.toEqual({ status: 'COMPLETED' });
    expect(await probe().count(key.tenantId)).toBe(0);
    expect((await world.workRow(key))?.counts).toEqual({ probe: 25 });
    const [completion] = await completions(key);
    expect(await completions(key)).toHaveLength(1);
    expect(dataOf(completion!).counts).toEqual({ probe: 25 });
  });

  it('rollback_after_a_batch_leaves_counts_and_rows_unchanged', async () => {
    const key = await world.seedJob();
    await probe().seed(key.tenantId, 8);

    await expect(
      run(key, async (session) => {
        await session.eraseTable('probe', async (limit) => {
          await probe().deleteBatch(key.tenantId, limit);
          throw new Error('failed after the delete');
        });
      }),
    ).rejects.toThrow('failed after the delete');
    expect(await probe().count(key.tenantId)).toBe(8);
    expect((await world.workRow(key))?.counts).toEqual({});
  });

  it('finalize_commits_result_and_completion_together_and_clears_checkpoint_and_lease', async () => {
    const key = await world.seedJob();
    await run(key, async (session) => {
      await session.saveCheckpoint({ cursor: 'tmp-slug' });
      return { metadata: { note: 'ok' } };
    });
    const row = await world.workRow(key);
    expect(row).toMatchObject({
      checkpoint: {},
      lease_expires_at: null,
      next_due_at: null,
      result: { counts: {}, metadata: { note: 'ok' } },
    });
    expect(row?.completed_at).toBeInstanceOf(Date);
    expect(await completions(key)).toHaveLength(1);
  });

  it('completion_rollback_leaves_no_outbox_row_and_no_result', async () => {
    const key = await world.seedJob();
    world.outbox.failNextPublishAfterInsert();
    await expect(run(key, async () => ({ metadata: { note: 'x' } }))).rejects.toThrow(
      'failed after the outbox insert',
    );
    const row = await world.workRow(key);
    expect(row?.result).toBeNull();
    expect(row?.completed_at).toBeNull();
    // The insert had succeeded inside the transaction; the rollback removed it with the result.
    expect(await completions(key)).toHaveLength(0);
    // The failure released the lease: the redelivery is not turned away as busy.
    await expect(run(key, async () => undefined)).resolves.toEqual({ status: 'COMPLETED' });
  });

  it('a_completed_replay_reemits_original_counts_and_metadata_with_a_new_event_id, and a_replay_preserves_unresolved_charge_ids_and_warning', async () => {
    const key = await world.seedJob('PROVIDER');
    await probe().seed(key.tenantId, 3);
    await run(key, async (session) => {
      await eraseProbe(key, 10)(session);
      await session.recordUnknownOutcome('charge-9', { attempts: 5 });
      session.resolveUnknownOutcome('charge-9');
      return { metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['charge-9'] } };
    });
    await expect(
      run(key, async () => {
        throw new Error('must not run');
      }),
    ).resolves.toEqual({ status: 'REPLAYED' });
    const [first, replay] = await completions(key);
    expect(replay?.id).not.toBe(first?.id);
    expect(dataOf(replay!)).toEqual(dataOf(first!));
    expect(dataOf(replay!)).toMatchObject({
      counts: { probe: 3 },
      metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['charge-9'] },
    });
  });

  it('a_confirmed_external_removal_is_counted_durably_and_a_crash_before_it_leaves_the_count_unchanged', async () => {
    const key = await world.seedJob('PROVIDER');
    await expect(
      run(key, async () => {
        throw new Error('crashed after the external call, before recording it');
      }),
    ).rejects.toThrow('crashed after');
    expect((await world.workRow(key))?.counts).toEqual({});

    await run(key, async (session) => {
      await session.recordConfirmed('gcs_objects', 4);
      await session.recordConfirmed('gcs_objects', 3);
    });
    expect((await world.workRow(key))?.result).toMatchObject({ counts: { gcs_objects: 7 } });
  });

  it('a_crash_after_resolving_an_outcome_keeps_it_recorded_so_the_redelivery_still_warns', async () => {
    const key = await world.seedJob('PROVIDER');
    await expect(
      run(key, async (session) => {
        await session.recordUnknownOutcome('charge-7', { attempts: 5 });
        session.resolveUnknownOutcome('charge-7');
        throw new Error('process died before finalize');
      }),
    ).rejects.toThrow('process died before finalize');
    expect((await world.workRow(key))?.unknown_outcomes).toEqual({ 'charge-7': { attempts: 5 } });

    await run(key, async (session) => {
      expect(Object.keys(session.unknownOutcomes)).toEqual(['charge-7']);
      session.resolveUnknownOutcome('charge-7');
      return { metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['charge-7'] } };
    });
    const row = await world.workRow(key);
    expect(row?.unknown_outcomes).toEqual({});
    expect(row?.result).toMatchObject({
      metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['charge-7'] },
    });
    expect(await completions(key)).toHaveLength(1);
  });

  it('at_the_time_budget_it_checkpoints_and_enqueues_one_continuation', async () => {
    const key = await world.seedJob();
    await probe().seed(key.tenantId, 4);
    await expect(
      run(key, async (session) => {
        await session.eraseTable(
          'probe',
          async (limit) => {
            const deleted = await probe().deleteBatch(key.tenantId, Math.min(limit, 2));
            world.clock.advanceBy(PURGE_TIME_BUDGET_MS + 1);
            return deleted;
          },
          (deleted) => ({ lastBatch: deleted }),
        );
      }),
    ).resolves.toEqual({ status: 'CONTINUED' });

    const row = await world.workRow(key);
    expect(row).toMatchObject({ lease_expires_at: null, completed_at: null });
    expect(row?.next_due_at).toBeInstanceOf(Date);
    expect(row?.checkpoint).toEqual({ lastBatch: 2 });
    expect(await completions(key)).toHaveLength(0);
    const [continuation] = await continuations(key);
    expect(await continuations(key)).toHaveLength(1);
    expect(dataOf(continuation!)).toEqual({ purgeJobId: key.jobId, reason: 'OPERATOR_REQUEST' });
  });

  it('checkpoint_and_continuation_outbox_roll_back_together', async () => {
    const key = await world.seedJob();
    const yieldWith = async (
      session: Parameters<ExecuteTenantPurgeWorkInput['work']>[0],
    ): Promise<void> => {
      await session.saveCheckpoint({ cursor: 'committed' });
      session.continueWith({ cursor: 'next' });
    };

    // The continuation's outbox insert succeeds, then the transaction fails: the new checkpoint,
    // the lease release and the outbox row all roll back, and the kit frees the lease so the
    // redelivery is not turned away.
    world.outbox.failNextPublishAfterInsert();
    await expect(run(key, yieldWith)).rejects.toThrow('failed after the outbox insert');
    const failed = await world.workRow(key);
    expect(failed?.checkpoint).toEqual({ cursor: 'committed' });
    expect(failed?.lease_expires_at).toBeNull();
    expect(await continuations(key)).toHaveLength(0);

    // The redelivery stores the checkpoint and the continuation together.
    await expect(run(key, yieldWith)).resolves.toEqual({ status: 'CONTINUED' });
    expect((await world.workRow(key))?.checkpoint).toEqual({ cursor: 'next' });
    expect(await continuations(key)).toHaveLength(1);
  });

  it('a_participant_that_resolves_an_outcome_must_report_it_in_the_metadata', async () => {
    const key = await world.seedJob('PROVIDER');
    await expect(
      run(key, async (session) => {
        await session.recordUnknownOutcome('charge-5', { attempts: 5 });
        session.resolveUnknownOutcome('charge-5');
      }),
    ).rejects.toThrow(/reported in the metadata/);
    const row = await world.workRow(key);
    expect(row?.unknown_outcomes).toEqual({ 'charge-5': { attempts: 5 } });
    expect(row?.completed_at).toBeNull();
    expect(await completions(key)).toHaveLength(0);
  });

  it('a_duplicate_during_a_live_lease_is_acknowledged_and_next_due_at_stays_set', async () => {
    const key = await world.seedJob();
    let duplicate: unknown;
    await run(key, async () => {
      duplicate = await run(key, async () => {
        throw new Error('the duplicate must not run');
      });
      const row = await world.workRow(key);
      expect(row?.next_due_at).toEqual(row?.lease_expires_at);
      expect(row?.next_due_at).not.toBeNull();
    });
    expect(duplicate).toEqual({ status: 'BUSY' });
  });
});
