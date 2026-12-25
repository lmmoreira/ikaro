import { TenantPurgeWorkRecordBuilder } from '../../test/builders/shared';
import { AdvanceableClock } from '../../test/infrastructure/advanceable-clock';
import { InMemoryOutboxPublisher } from '../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantPurgeDispatchValidator } from '../../test/infrastructure/in-memory-tenant-purge-dispatch-validator';
import { InMemoryTenantPurgeWorkRepository } from '../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { InMemoryTransactionManager } from '../../test/infrastructure/in-memory-transaction-manager';
import { BatchEraser } from './batch-eraser';
import { TenantPurgeContextCompleted } from './events/tenant-purge-context-completed.event';
import { TenantPurgeRequested } from './events/tenant-purge-requested.event';
import { TenantPurgeRootRequested } from './events/tenant-purge-root-requested.event';
import { TenantPurgeCompletionPublisher } from './tenant-purge-completion.publisher';
import { PURGE_LEASE_TTL_MS, PURGE_TIME_BUDGET_MS } from './tenant-purge-kit.constants';
import {
  TenantPurgeInvalidWorkValueError,
  TenantPurgeUnresolvedOutcomesError,
} from './tenant-purge-work.errors';
import { TenantPurgeWorkService } from './tenant-purge-work.service';
import { TenantPurgeWorkTransitions } from './tenant-purge-work.transitions';
import type { ExecuteTenantPurgeWorkInput, TenantPurgeWorkKey } from './tenant-purge-work.types';

const tenantId = 'tenant-a';
const jobId = 'job-1';
const key: TenantPurgeWorkKey = { tenantId, jobId, participant: 'BOOKING' };

function build() {
  const txManager = new InMemoryTransactionManager();
  const outbox = new InMemoryOutboxPublisher(txManager);
  const repo = new InMemoryTenantPurgeWorkRepository();
  const clock = new AdvanceableClock(new Date('2026-12-01T10:00:00.000Z'));
  const validator = new InMemoryTenantPurgeDispatchValidator();
  const transitions = new TenantPurgeWorkTransitions(
    txManager,
    repo,
    clock,
    outbox,
    new TenantPurgeCompletionPublisher(outbox),
  );
  const service = new TenantPurgeWorkService(
    validator,
    txManager,
    repo,
    clock,
    transitions,
    new BatchEraser(),
  );
  return { service, txManager, outbox, repo, clock, validator };
}

function input(
  work: ExecuteTenantPurgeWorkInput['work'],
  overrides: Partial<ExecuteTenantPurgeWorkInput> = {},
): ExecuteTenantPurgeWorkInput {
  return {
    ...key,
    correlationId: 'corr-1',
    phase: { kind: 'REQUESTED', reason: 'OPERATOR_REQUEST' },
    work,
    ...overrides,
  };
}

const completions = (outbox: InMemoryOutboxPublisher): TenantPurgeContextCompleted[] =>
  outbox.published.filter(
    (event): event is TenantPurgeContextCompleted => event instanceof TenantPurgeContextCompleted,
  );

describe('TenantPurgeWorkService', () => {
  it('refuses_unknown_cross_tenant_terminal_failed_and_premature_platform_jobs: a refused admission deletes nothing and creates no row', async () => {
    const { service, validator, repo, outbox } = build();
    validator.refuseWith('JOB_NOT_ACTIVE');
    let ran = false;
    const result = await service.execute(
      input(async () => {
        ran = true;
      }),
    );
    expect(result).toEqual({ status: 'REFUSED', reason: 'JOB_NOT_ACTIVE' });
    expect(ran).toBe(false);
    expect(repo.size).toBe(0);
    expect(outbox.published).toHaveLength(0);
    expect(validator.requests[0]).toMatchObject({ ...key, correlationId: 'corr-1' });
  });

  it('erases in committed batches, sums per-table counts and completes with one completion event', async () => {
    const { service, repo, outbox } = build();
    const remaining = { bookings: 1100, lines: 40 };
    const result = await service.execute(
      input(async (session) => {
        for (const table of ['lines', 'bookings'] as const) {
          await session.eraseTable(table, async (limit) => {
            const deleted = Math.min(limit, remaining[table]);
            remaining[table] -= deleted;
            return deleted;
          });
        }
        return { metadata: { note: 'done' } };
      }),
    );
    expect(result).toEqual({ status: 'COMPLETED' });
    const row = repo.get(key);
    expect(row?.counts).toEqual({ lines: 40, bookings: 1100 });
    expect(row?.completedAt).not.toBeNull();
    expect(row?.checkpoint).toEqual({});
    expect(row?.leaseExpiresAt).toBeNull();
    expect(completions(outbox)).toHaveLength(1);
    expect(completions(outbox)[0]?.data).toMatchObject({
      purgeJobId: jobId,
      participant: 'BOOKING',
      counts: { lines: 40, bookings: 1100 },
      metadata: { note: 'done' },
    });
  });

  it('external_calls_never_run_inside_the_transaction: the work callback and the external call run outside any transaction', async () => {
    const { service, txManager } = build();
    const seen: boolean[] = [];
    await service.execute(
      input(async (session) => {
        seen.push(txManager.isInTransaction);
        await session.saveCheckpoint({ cursor: 1 });
        seen.push(txManager.isInTransaction);
      }),
    );
    expect(seen).toEqual([false, false]);
  });

  it('runs the participant deleteBatch inside the kit transaction', async () => {
    const { service, txManager } = build();
    const insideDelete: boolean[] = [];
    let first = true;
    await service.execute(
      input(async (session) => {
        await session.eraseTable('t', async () => {
          insideDelete.push(txManager.isInTransaction);
          if (first) {
            first = false;
            return 1;
          }
          return 0;
        });
      }),
    );
    expect(insideDelete).toEqual([true, true]);
  });

  it('unresolved_outcomes_block_finalize_until_resolved_into_metadata: never counted as confirmed', async () => {
    const { service, repo, outbox } = build();
    await expect(
      service.execute(
        input(async (session) => {
          await session.recordUnknownOutcome('charge-1', { attempts: 5 });
        }),
      ),
    ).rejects.toBeInstanceOf(TenantPurgeUnresolvedOutcomesError);
    expect(repo.get(key)?.completedAt).toBeNull();
    expect(repo.get(key)?.counts).toEqual({});
    expect(completions(outbox)).toHaveLength(0);

    const result = await service.execute(
      input(async (session) => {
        expect(Object.keys(repo.get(key)?.unknownOutcomes ?? {})).toEqual(['charge-1']);
        session.resolveUnknownOutcome('charge-1');
        return { metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['charge-1'] } };
      }),
    );
    expect(result).toEqual({ status: 'COMPLETED' });
    expect(completions(outbox)[0]?.data.counts).toEqual({});
    expect(completions(outbox)[0]?.data.metadata).toEqual({
      warning: 'OPEN_CHARGES_NOT_CANCELLED',
      chargeIds: ['charge-1'],
    });
  });

  it('at_the_time_budget_it_checkpoints_enqueues_one_continuation_and_stays_incomplete', async () => {
    const { service, repo, outbox, clock } = build();
    const result = await service.execute(
      input(async (session) => {
        await session.eraseTable('bookings', async () => {
          clock.advanceMs(PURGE_TIME_BUDGET_MS + 1);
          return 10;
        });
      }),
    );
    expect(result).toEqual({ status: 'CONTINUED' });
    const row = repo.get(key);
    expect(row?.counts).toEqual({ bookings: 10 });
    expect(row?.completedAt).toBeNull();
    expect(row?.leaseExpiresAt).toBeNull();
    expect(completions(outbox)).toHaveLength(0);
    expect(outbox.published).toHaveLength(1);
    const continuation = outbox.published[0] as TenantPurgeRequested;
    expect(continuation).toBeInstanceOf(TenantPurgeRequested);
    expect(continuation.data).toEqual({ purgeJobId: jobId, reason: 'OPERATOR_REQUEST' });
    expect(continuation.correlationId).toBe('corr-1');
  });

  it('a batch checkpoint commits with its rows and continueWith stores the cursor with the continuation', async () => {
    const { service, repo } = build();
    const result = await service.execute(
      input(async (session) => {
        const batches = [3, 0];
        await session.eraseTable(
          'bookings',
          async () => batches.shift() ?? 0,
          (deleted) => ({ cursor: `after-${deleted}` }),
        );
        expect(session.checkpoint).toEqual({ cursor: 'after-0' });
        session.continueWith({ cursor: 'next' });
      }),
    );
    expect(result).toEqual({ status: 'CONTINUED' });
    expect(repo.get(key)?.checkpoint).toEqual({ cursor: 'next' });
  });

  it('a_participant_that_resolves_an_outcome_must_report_it_in_the_metadata', async () => {
    const { service, repo } = build();
    await expect(
      service.execute(
        input(async (session) => {
          await session.recordUnknownOutcome('charge-1', { attempts: 5 });
          session.resolveUnknownOutcome('charge-1');
        }),
      ),
    ).rejects.toThrow(/reported in the metadata/);
    expect(Object.keys(repo.get(key)?.unknownOutcomes ?? {})).toEqual(['charge-1']);
  });

  it('resolving an outcome that was never recorded is refused', async () => {
    const { service } = build();
    await expect(
      service.execute(
        input(async (session) => {
          session.resolveUnknownOutcome('nope');
        }),
      ),
    ).rejects.toThrow(/No unknown outcome recorded/);
  });

  it('a PLATFORM continuation republishes TenantPurgeRootRequested', async () => {
    const { service, outbox, clock } = build();
    await service.execute(
      input(
        async (session) => {
          clock.advanceMs(PURGE_TIME_BUDGET_MS + 1);
          session.ensureTimeLeft();
        },
        { participant: 'PLATFORM', phase: { kind: 'ROOT' } },
      ),
    );
    expect(outbox.published[0]).toBeInstanceOf(TenantPurgeRootRequested);
    expect((outbox.published[0] as TenantPurgeRootRequested).data).toEqual({ purgeJobId: jobId });
  });

  it('a delivery with a live lease is BUSY: acknowledged without work, the lease stays', async () => {
    const { service, repo, outbox } = build();
    const live = new TenantPurgeWorkRecordBuilder()
      .withTenantId(tenantId)
      .withJobId(jobId)
      .withLease(3, 1)
      .build();
    live.leaseExpiresAt = new Date('2026-12-01T10:01:00.000Z');
    repo.seed(live);
    let ran = false;
    const result = await service.execute(
      input(async () => {
        ran = true;
      }),
    );
    expect(result).toEqual({ status: 'BUSY' });
    expect(ran).toBe(false);
    expect(repo.get(key)?.leaseGeneration).toBe(3);
    expect(repo.get(key)?.leaseExpiresAt).toEqual(live.leaseExpiresAt);
    expect(outbox.published).toHaveLength(0);
  });

  it('an_expired_lease_is_taken_over_and_the_stale_generation_is_rejected', async () => {
    const { service, repo, clock } = build();
    const second = jest.fn();
    const first = await service.execute(
      input(async (session) => {
        await session.eraseTable('t', async () => 0);
        clock.advanceMs(PURGE_LEASE_TTL_MS + 1);
        const takeover = await service.execute(
          input(async () => {
            second();
          }),
        );
        expect(takeover).toEqual({ status: 'COMPLETED' });
        // The stale holder's next durable step is refused by the generation check.
        await session.saveCheckpoint({ cursor: 9 });
      }),
    );
    expect(first).toEqual({ status: 'LEASE_LOST' });
    expect(second).toHaveBeenCalledTimes(1);
    expect(repo.get(key)?.leaseGeneration).toBe(2);
    expect(repo.get(key)?.checkpoint).toEqual({});
  });

  it('setCount_assigns_an_absolute_value: a second call replaces the first and a replay re-emits the final one (M27-S11)', async () => {
    const { service, repo, outbox } = build();
    await service.execute(
      input(async (session) => {
        await session.setCount('cancelled', 7);
        await session.setCount('cancelled', 3);
        await session.setCount('unresolved', 0);
      }),
    );
    expect(repo.get(key)?.counts).toEqual({ cancelled: 3, unresolved: 0 });
    await service.execute(input(async () => undefined));
    const [first, replay] = completions(outbox);
    expect(first?.data.counts).toEqual({ cancelled: 3, unresolved: 0 });
    expect(replay?.data.counts).toEqual(first?.data.counts);
  });

  it('setCount_survives_a_continuation: the count is in the work row, so the next delivery sees it', async () => {
    const { service, repo } = build();
    await service.execute(
      input(async (session) => {
        await session.setCount('found', 4);
        session.continueWith({ completedPasses: 1 });
      }),
    );
    expect(repo.get(key)?.counts).toEqual({ found: 4 });
    await service.execute(
      input(async (session) => {
        expect(session.counts).toEqual({ found: 4 });
      }),
    );
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'setCount_rejects_%s: only a non-negative integer is a count',
    async (value) => {
      const { service, repo } = build();
      await expect(
        service.execute(input(async (session) => session.setCount('cancelled', value))),
      ).rejects.toBeInstanceOf(TenantPurgeInvalidWorkValueError);
      expect(repo.get(key)?.counts).toEqual({});
    },
  );

  it('a_completed_replay_reemits_original_counts_and_metadata_with_a_new_event_id', async () => {
    const { service, outbox } = build();
    await service.execute(
      input(async (session) => {
        await session.eraseTable('t', async (limit) =>
          limit > 0 && outbox.published.length === 0 ? 0 : 0,
        );
        return { metadata: { keep: 'me' } };
      }),
    );
    const original = completions(outbox)[0] as TenantPurgeContextCompleted;
    let ran = false;
    const replay = await service.execute(
      input(async () => {
        ran = true;
      }),
    );
    expect(replay).toEqual({ status: 'REPLAYED' });
    expect(ran).toBe(false);
    const replayed = completions(outbox)[1] as TenantPurgeContextCompleted;
    expect(replayed.eventId).not.toBe(original.eventId);
    expect(replayed.data).toEqual(original.data);
  });

  it('a_job_marked_failed_mid_invocation_finishes_within_budget: admission is checked once per delivery', async () => {
    const { service, validator, outbox } = build();
    const result = await service.execute(
      input(async () => {
        validator.refuseWith('JOB_NOT_ACTIVE');
      }),
    );
    expect(result).toEqual({ status: 'COMPLETED' });
    expect(completions(outbox)).toHaveLength(1);
  });

  it('releases the lease and rethrows when the work fails, so the redelivery is not turned away as busy', async () => {
    const { service, repo } = build();
    await expect(
      service.execute(
        input(async () => {
          throw new Error('disk full');
        }),
      ),
    ).rejects.toThrow('disk full');
    const row = repo.get(key);
    expect(row?.leaseExpiresAt).toBeNull();
    expect(row?.completedAt).toBeNull();
    const retry = await service.execute(input(async () => undefined));
    expect(retry).toEqual({ status: 'COMPLETED' });
  });

  it('rejects metadata above the size cap at finalize and leaves the work incomplete', async () => {
    const { service, repo } = build();
    await expect(
      service.execute(input(async () => ({ metadata: { blob: 'x'.repeat(20_000) } }))),
    ).rejects.toBeInstanceOf(TenantPurgeInvalidWorkValueError);
    expect(repo.get(key)?.completedAt).toBeNull();
  });
});
