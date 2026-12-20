import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { NON_ROOT_PURGE_PARTICIPANTS } from '../../../../shared/purge/purge-participants';
import { IllegalPurgeJobTransitionError } from '../../domain/errors/purge.errors';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { PURGE_STALL_MINUTES } from '../../domain/tenant-purge-job.types';
import { RetryTenantPurgeUseCase } from './retry-tenant-purge.use-case';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const TENANT = '0197b0a0-0000-7000-8000-000000000001';
const MINUTE = 60_000;
const CORRELATION = '0197b0a0-0000-7000-8000-0000000000c1';

describe('RetryTenantPurgeUseCase', () => {
  let jobs: InMemoryTenantPurgeJobRepository;
  let work: InMemoryTenantPurgeWorkRepository;
  let audits: InMemoryOperatorAuditRepository;
  let outbox: InMemoryOutboxPublisher;
  let clock: AdvanceableClock;
  let useCase: RetryTenantPurgeUseCase;

  const seed = (
    status: Parameters<TenantPurgeJobBuilder['withStatus']>[0],
    configure: (builder: TenantPurgeJobBuilder) => TenantPurgeJobBuilder = (b) => b,
  ): TenantPurgeJob => {
    const job = configure(
      new TenantPurgeJobBuilder()
        .withTenantId(TENANT)
        .withStatus(status)
        .withRequestedAt(new Date(NOW.getTime() - 5 * 60 * MINUTE))
        .withUpdatedAt(new Date(NOW.getTime() - 2 * PURGE_STALL_MINUTES * MINUTE)),
    ).build();
    jobs.saved.push(job);
    return job;
  };
  const run = (tenantId = TENANT) =>
    useCase.execute({ tenantId, operator: 'ana', correlationId: CORRELATION });

  beforeEach(() => {
    clock = new AdvanceableClock(NOW);
    jobs = new InMemoryTenantPurgeJobRepository(clock);
    work = new InMemoryTenantPurgeWorkRepository();
    audits = new InMemoryOperatorAuditRepository();
    const tx = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(tx);
    useCase = new RetryTenantPurgeUseCase(jobs, work, audits, outbox, tx, clock);
  });

  it('a FAILED job goes IN_PROGRESS with last_error cleared and republishes TenantPurgeRequested', async () => {
    const job = seed('FAILED', (b) => b.withLastError('[BOOKING] FK_VIOLATION'));

    await expect(run()).resolves.toEqual({ purgeJobId: job.id, phase: 'REQUESTED' });

    expect(job.status).toBe('IN_PROGRESS');
    expect(job.lastError).toBeNull();
    expect(job.updatedAt).toEqual(NOW);
    expect(outbox.published).toHaveLength(1);
    expect(outbox.published[0]).toMatchObject({
      tenantId: TENANT,
      correlationId: CORRELATION,
      eventName: 'TenantPurgeRequested',
      data: { purgeJobId: job.id, reason: 'OPERATOR_REQUEST' },
    });
  });

  it('with all eight non-root steps recorded it republishes TenantPurgeRootRequested', async () => {
    const job = seed('FAILED', (b) => b.withSteps(NON_ROOT_PURGE_PARTICIPANTS));

    await expect(run()).resolves.toMatchObject({ phase: 'ROOT' });

    expect(outbox.published[0]).toMatchObject({
      eventName: 'TenantPurgeRootRequested',
      data: { purgeJobId: job.id },
    });
  });

  it('with seven steps it still asks for the participants, not the root', async () => {
    seed('FAILED', (b) => b.withSteps(NON_ROOT_PURGE_PARTICIPANTS.slice(0, 7)));
    await expect(run()).resolves.toMatchObject({ phase: 'REQUESTED' });
  });

  it('a stalled IN_PROGRESS job is saved (the stall clears) and republished', async () => {
    const job = seed('IN_PROGRESS');
    expect(job.isStalled(NOW, null)).toBe(true);

    await expect(run()).resolves.toMatchObject({ purgeJobId: job.id });

    expect(job.status).toBe('IN_PROGRESS');
    expect(job.updatedAt).toEqual(NOW);
    expect(job.isStalled(NOW, null)).toBe(false);
    expect(outbox.published).toHaveLength(1);
  });

  it('a REQUESTED job with no progress for an hour is stalled too', async () => {
    seed('REQUESTED');
    await expect(run()).resolves.toMatchObject({ phase: 'REQUESTED' });
  });

  it('a work row that committed recently keeps a long-running job from being retried', async () => {
    const job = seed('IN_PROGRESS');
    await work.createIfAbsent(
      { tenantId: TENANT, jobId: job.id, participant: 'BOOKING' },
      new Date(NOW.getTime() - 5 * MINUTE),
    );
    await expect(run()).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
    expect(outbox.published).toHaveLength(0);
  });

  it('exactly 60 minutes without progress is not stalled: 409', async () => {
    seed('IN_PROGRESS', (b) =>
      b.withUpdatedAt(new Date(NOW.getTime() - PURGE_STALL_MINUTES * MINUTE)),
    );
    await expect(run()).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
  });

  it.each(['COMPLETED'] as const)(
    'refuses a %s job (409 BILLING_CONCURRENT_MODIFICATION)',
    async (status) => {
      seed(status);
      await expect(run()).rejects.toMatchObject({ code: 'BILLING_CONCURRENT_MODIFICATION' });
      expect(audits.saved).toHaveLength(0);
      expect(outbox.published).toHaveLength(0);
    },
  );

  it('refuses a non-stalled in-flight job', async () => {
    seed('IN_PROGRESS', (b) => b.withUpdatedAt(new Date(NOW.getTime() - 10 * MINUTE)));
    await expect(run()).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
  });

  it('refuses a tenant with no job', async () => {
    await expect(run()).rejects.toMatchObject({ code: 'BILLING_CONCURRENT_MODIFICATION' });
  });

  it('tenant isolation: another tenant retry never touches this tenant job', async () => {
    const job = seed('FAILED');
    await expect(run('0197b0a0-0000-7000-8000-000000000002')).rejects.toBeInstanceOf(
      IllegalPurgeJobTransitionError,
    );
    expect(job.status).toBe('FAILED');
  });

  it('audits RETRY_PURGE with an empty payload and no reason', async () => {
    seed('FAILED');
    await run();
    expect(audits.saved).toHaveLength(1);
    expect(audits.saved[0]).toMatchObject({
      action: 'RETRY_PURGE',
      actor: 'ana',
      tenantId: TENANT,
    });
    expect(audits.saved[0]?.payload()).toEqual({});
  });

  it('the latest of several jobs by requested_at is the one retried (UC-149 A3)', async () => {
    const older = seed('COMPLETED', (b) =>
      b.withRequestedAt(new Date(NOW.getTime() - 48 * 60 * MINUTE)),
    );
    const newer = seed('FAILED', (b) => b.withRequestedAt(new Date(NOW.getTime() - 60 * MINUTE)));
    await expect(run()).resolves.toMatchObject({ purgeJobId: newer.id });
    expect(older.status).toBe('COMPLETED');
  });

  it('a second retry of the same job is refused: the first moved updated_at', async () => {
    seed('IN_PROGRESS');
    await run();
    await expect(run()).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
    expect(outbox.published).toHaveLength(1);
  });
});
