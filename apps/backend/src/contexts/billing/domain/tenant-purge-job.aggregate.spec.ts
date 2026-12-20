import {
  PURGE_PARTICIPANTS,
  type PurgeParticipant,
} from '../../../shared/purge/purge-participants';
import { TenantPurgeJobBuilder } from '../../../test/builders/billing';
import { IllegalPurgeJobTransitionError, PurgeJobInvariantError } from './errors/purge.errors';
import { TenantPurgeJob } from './tenant-purge-job.aggregate';
import type { PurgeJobStatus } from './tenant-purge-job.types';

const NOW = new Date('2026-12-14T12:00:00.000Z');
const NON_ROOT = PURGE_PARTICIPANTS.filter((p) => p !== 'PLATFORM');
const EMPTY = { counts: {} };

function record(job: TenantPurgeJob, participant: PurgeParticipant) {
  return job.recordStep(participant, NOW, EMPTY);
}

function jobWithEightSteps(): TenantPurgeJob {
  return new TenantPurgeJobBuilder().withStatus('IN_PROGRESS').withSteps(NON_ROOT).build();
}

describe('TenantPurgeJob', () => {
  describe('create', () => {
    it('starts REQUESTED, new, with no steps and no completion', () => {
      const job = TenantPurgeJob.create({ tenantId: 't-1', reason: 'SUSPENSION_AGE', now: NOW });

      expect(job).toMatchObject({
        tenantId: 't-1',
        reason: 'SUSPENSION_AGE',
        status: 'REQUESTED',
        completedAt: null,
        lastError: null,
        isNew: true,
      });
      expect(job.requestedAt).toEqual(NOW);
      expect(job.steps).toEqual([]);
      expect(job.id).toEqual(expect.any(String));
    });

    it('markPersisted clears the new flag and the pending steps', () => {
      const job = TenantPurgeJob.create({ tenantId: 't-1', reason: 'SUSPENSION_AGE', now: NOW });
      record(job, 'BOOKING');
      expect(job.pendingSteps).toHaveLength(1);

      job.markPersisted(NOW);

      expect(job.isNew).toBe(false);
      expect(job.pendingSteps).toEqual([]);
      expect(job.steps).toHaveLength(1);
    });
  });

  describe('recordStep', () => {
    it('the first recorded step moves REQUESTED to IN_PROGRESS', () => {
      const job = new TenantPurgeJobBuilder().build();

      const outcome = job.recordStep('STORAGE', NOW, { counts: { objects: 4 } });

      expect(outcome).toEqual({ recorded: true, rootRequestDue: false, completed: false });
      expect(job.status).toBe('IN_PROGRESS');
      expect(job.steps[0]).toMatchObject({ participant: 'STORAGE', counts: { objects: 4 } });
    });

    it('a duplicate participant is not recorded and keeps the first counts', () => {
      const job = new TenantPurgeJobBuilder().build();
      job.recordStep('BOOKING', NOW, { counts: { bookings: 1 } });

      const outcome = job.recordStep('BOOKING', NOW, { counts: { bookings: 99 } });

      expect(outcome).toEqual({ recorded: false, rootRequestDue: false, completed: false });
      expect(job.steps).toHaveLength(1);
      expect(job.steps[0].counts).toEqual({ bookings: 1 });
      expect(job.pendingSteps).toHaveLength(1);
    });

    it('rootRequestDue is true exactly once, on the 8th distinct non-root step', () => {
      const job = new TenantPurgeJobBuilder().build();

      const outcomes = NON_ROOT.map((participant) => record(job, participant));

      expect(outcomes.map((o) => o.rootRequestDue)).toEqual([
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      ]);
      expect(outcomes.every((o) => o.recorded)).toBe(true);
      // a replay of the 8th, and anything after it, never makes the root due again
      expect(record(job, NON_ROOT[7]).rootRequestDue).toBe(false);
    });

    it.each([
      [[...NON_ROOT]],
      [[...NON_ROOT].reverse()],
      [
        [
          'PROVIDER',
          'STORAGE',
          'BILLING',
          'NOTIFICATION',
          'LOYALTY',
          'STAFF',
          'CUSTOMER',
          'BOOKING',
        ],
      ],
    ] as [PurgeParticipant[]][])('the 8th step makes the root due in any order (%#)', (order) => {
      const job = new TenantPurgeJobBuilder().build();

      const outcomes = order.map((participant) => record(job, participant));

      expect(outcomes.filter((o) => o.rootRequestDue)).toHaveLength(1);
      expect(outcomes[7].rootRequestDue).toBe(true);
    });

    it('PLATFORM before the other eight is not recorded and changes nothing', () => {
      const job = new TenantPurgeJobBuilder().build();
      record(job, 'BOOKING');

      const outcome = record(job, 'PLATFORM');

      expect(outcome).toEqual({ recorded: false, rootRequestDue: false, completed: false });
      expect(job.status).toBe('IN_PROGRESS');
      expect(job.steps.map((s) => s.participant)).toEqual(['BOOKING']);
    });

    it('PLATFORM attempts interleaved with the eight are all refused, and the last one completes', () => {
      const job = new TenantPurgeJobBuilder().build();

      const outcomes = NON_ROOT.flatMap((participant) => [
        record(job, participant),
        record(job, 'PLATFORM'),
      ]);
      const platformAttempts = outcomes.filter((_, i) => i % 2 === 1);
      const final = record(job, 'PLATFORM');

      expect(platformAttempts.slice(0, 7).every((o) => !o.recorded)).toBe(true);
      expect(platformAttempts[7]).toEqual({
        recorded: true,
        rootRequestDue: false,
        completed: true,
      });
      expect(final.recorded).toBe(false);
      expect(job.status).toBe('COMPLETED');
    });

    it('PLATFORM as the very first step on a REQUESTED job is not recorded', () => {
      const job = new TenantPurgeJobBuilder().build();

      expect(record(job, 'PLATFORM').recorded).toBe(false);
      expect(job.status).toBe('REQUESTED');
    });

    it('PLATFORM after the other eight completes the job and stamps the completion time', () => {
      const job = jobWithEightSteps();

      const outcome = record(job, 'PLATFORM');

      expect(outcome).toEqual({ recorded: true, rootRequestDue: false, completed: true });
      expect(job.status).toBe('COMPLETED');
      expect(job.completedAt).toEqual(NOW);
      expect(job.steps).toHaveLength(9);
    });

    it.each<PurgeJobStatus>(['FAILED', 'COMPLETED'])(
      'a step on a %s job is not recorded and adds no pending step',
      (status) => {
        const job = new TenantPurgeJobBuilder().withStatus(status).build();

        const outcome = record(job, 'BOOKING');

        expect(outcome).toEqual({ recorded: false, rootRequestDue: false, completed: false });
        expect(job.pendingSteps).toEqual([]);
        expect(job.status).toBe(status);
      },
    );

    it('completed_job_never_moves_back: a COMPLETED job stays COMPLETED whatever is sent', () => {
      const job = new TenantPurgeJobBuilder()
        .withStatus('COMPLETED')
        .withCompletedAt(NOW)
        .withSteps(PURGE_PARTICIPANTS)
        .build();

      PURGE_PARTICIPANTS.forEach((participant) => record(job, participant));
      expect(() => job.retry()).toThrow(IllegalPurgeJobTransitionError);
      expect(() => job.markFailed('late dead letter')).toThrow(IllegalPurgeJobTransitionError);

      expect(job.status).toBe('COMPLETED');
      expect(job.completedAt).toEqual(NOW);
    });

    it('queues only the steps recorded since the job was loaded', () => {
      const job = new TenantPurgeJobBuilder()
        .withStatus('IN_PROGRESS')
        .withSteps(['BOOKING'])
        .build();
      expect(job.pendingSteps).toEqual([]);

      record(job, 'CUSTOMER');

      expect(job.pendingSteps.map((s) => s.participant)).toEqual(['CUSTOMER']);
    });
  });

  describe('input validation (PurgeJobInvariantError)', () => {
    it('rejects an unknown participant, whatever the job state', () => {
      const failed = new TenantPurgeJobBuilder().withStatus('FAILED').build();

      expect(() => failed.recordStep('NOPE' as PurgeParticipant, NOW, EMPTY)).toThrow(
        PurgeJobInvariantError,
      );
    });

    it.each([[{ rows: -1 }], [{ rows: 1.5 }], [{ rows: Number.NaN }], [{ rows: '3' }], [[1, 2]]])(
      'rejects counts %j that are not a plain object of non-negative integers',
      (counts) => {
        const job = new TenantPurgeJobBuilder().build();

        expect(() =>
          job.recordStep('BOOKING', NOW, { counts: counts as Record<string, number> }),
        ).toThrow(PurgeJobInvariantError);
      },
    );

    // `recordStep` is typed for a plain object; the cast feeds the runtime guard the values a typed
    // caller cannot produce (an array, a string, a number), and no typed path reaches that branch.
    it.each([[[1]], ['text'], [7]])(
      'rejects metadata %j that is not a plain object',
      (metadata) => {
        const job = new TenantPurgeJobBuilder().build();

        expect(() =>
          job.recordStep('PROVIDER', NOW, {
            counts: {},
            metadata: metadata as unknown as Record<string, unknown>,
          }),
        ).toThrow(PurgeJobInvariantError);
      },
    );

    it('accepts zero counts, an empty tally and an omitted metadata', () => {
      const job = new TenantPurgeJobBuilder().build();

      expect(job.recordStep('BOOKING', NOW, { counts: { rows: 0 } }).recorded).toBe(true);
      expect(job.recordStep('CUSTOMER', NOW, { counts: {} }).recorded).toBe(true);
      expect(job.steps[0].metadata).toBeNull();
    });
  });

  describe('status transitions', () => {
    it.each<PurgeJobStatus>(['REQUESTED', 'IN_PROGRESS'])(
      'markFailed moves %s to FAILED',
      (status) => {
        const job = new TenantPurgeJobBuilder().withStatus(status).build();

        job.markFailed('NO_PROGRESS');

        expect(job.status).toBe('FAILED');
        expect(job.lastError).toBe('NO_PROGRESS');
      },
    );

    it.each<PurgeJobStatus>(['FAILED', 'COMPLETED'])('markFailed from %s throws', (status) => {
      const job = new TenantPurgeJobBuilder().withStatus(status).build();

      expect(() => job.markFailed('x')).toThrow(IllegalPurgeJobTransitionError);
      expect(job.status).toBe(status);
    });

    it('retry moves FAILED to IN_PROGRESS and clears the last error', () => {
      const job = new TenantPurgeJobBuilder()
        .withStatus('FAILED')
        .withLastError('NO_PROGRESS')
        .build();

      job.retry();

      expect(job.status).toBe('IN_PROGRESS');
      expect(job.lastError).toBeNull();
    });

    it.each<PurgeJobStatus>(['REQUESTED', 'IN_PROGRESS', 'COMPLETED'])(
      'retry from %s throws and leaves the job as it was',
      (status) => {
        const job = new TenantPurgeJobBuilder().withStatus(status).build();

        expect(() => job.retry()).toThrow(
          expect.objectContaining({ name: 'IllegalPurgeJobTransitionError', from: status }),
        );
        expect(job.status).toBe(status);
      },
    );

    it('a retried job records steps again', () => {
      const job = new TenantPurgeJobBuilder().withStatus('FAILED').build();
      job.retry();

      expect(record(job, 'BOOKING').recorded).toBe(true);
    });
  });

  describe('reconstitute', () => {
    it('copies what it is given and is not new', () => {
      const job = new TenantPurgeJobBuilder()
        .withStatus('IN_PROGRESS')
        .withSteps(['BOOKING', 'STAFF'])
        .build();

      expect(job.isNew).toBe(false);
      expect(job.steps.map((s) => s.participant)).toEqual(['BOOKING', 'STAFF']);
      expect(job.pendingSteps).toEqual([]);
    });
  });
  describe('updatedAt and isStalled', () => {
    const MINUTE = 60_000;
    const T0 = new Date('2026-12-14T09:00:00.000Z');
    const at = (ms: number): Date => new Date(T0.getTime() + ms);
    const job = (status: PurgeJobStatus = 'IN_PROGRESS'): TenantPurgeJob =>
      new TenantPurgeJobBuilder().withStatus(status).withUpdatedAt(T0).build();

    it('create stamps updatedAt with the request time and markPersisted carries the saved time', () => {
      const created = TenantPurgeJob.create({
        tenantId: 't-1',
        reason: 'SUSPENSION_AGE',
        now: NOW,
      });
      expect(created.updatedAt).toEqual(NOW);
      created.markPersisted(at(5 * MINUTE));
      expect(created.updatedAt).toEqual(at(5 * MINUTE));
    });

    it('is stalled at 60 minutes and 0.001 s, not at 59:59 or exactly 60:00', () => {
      expect(job().isStalled(at(60 * MINUTE + 1), null)).toBe(true);
      expect(job().isStalled(at(60 * MINUTE), null)).toBe(false);
      expect(job().isStalled(at(60 * MINUTE - 1000), null)).toBe(false);
    });

    it('the newest of the job and the work rows wins', () => {
      const later = at(30 * MINUTE);
      expect(job().isStalled(at(61 * MINUTE), later)).toBe(false);
      expect(job().isStalled(at(91 * MINUTE), later)).toBe(true);
      // Work rows older than the job row never pull progress backwards.
      expect(job().isStalled(at(61 * MINUTE), at(-10 * MINUTE))).toBe(true);
    });

    it('a job with no work rows is judged on its own updatedAt', () => {
      expect(job('REQUESTED').isStalled(at(61 * MINUTE), null)).toBe(true);
    });

    it.each(['FAILED', 'COMPLETED'] as const)('a %s job is never stalled', (status) => {
      expect(job(status).isStalled(at(24 * 60 * MINUTE), null)).toBe(false);
    });
  });
});
