import { PurgeInProgressError } from '../../../contexts/billing/domain/errors/purge.errors';
import { TenantPurgeJob } from '../../../contexts/billing/domain/tenant-purge-job.aggregate';
import { TenantPurgeJobBuilder } from '../../builders/billing';
import { AdvanceableClock } from '../../infrastructure/advanceable-clock';
import { InMemoryTenantPurgeJobRepository } from './in-memory-tenant-purge-job.repository';

const NOW = new Date('2026-12-14T12:00:00.000Z');

describe('InMemoryTenantPurgeJobRepository', () => {
  let repo: InMemoryTenantPurgeJobRepository;

  beforeEach(() => {
    repo = new InMemoryTenantPurgeJobRepository();
  });

  it('stamps updatedAt from the injected clock on every save', async () => {
    const clock = new AdvanceableClock(NOW);
    const stamped = new InMemoryTenantPurgeJobRepository(clock);
    const job = TenantPurgeJob.create({ tenantId: 't-1', reason: 'SUSPENSION_AGE', now: NOW });
    clock.advanceMs(90_000);

    await stamped.save(job);

    expect(job.updatedAt).toEqual(new Date(NOW.getTime() + 90_000));
  });

  it("findById returns the tenant's own job by id and null for another tenant's id", async () => {
    const job = new TenantPurgeJobBuilder().withTenantId('t-1').build();
    repo.saved.push(job);

    expect((await repo.findById('t-1', job.id))?.id).toBe(job.id);
    expect(await repo.findById('t-2', job.id)).toBeNull();
  });

  it('rejects a second in-flight job for a tenant with PurgeInProgressError (B-Q1)', async () => {
    await repo.save(TenantPurgeJob.create({ tenantId: 't-1', reason: 'SUSPENSION_AGE', now: NOW }));

    await expect(
      repo.save(TenantPurgeJob.create({ tenantId: 't-1', reason: 'OPERATOR_REQUEST', now: NOW })),
    ).rejects.toBeInstanceOf(PurgeInProgressError);
  });

  it('allows another tenant, and a new job once the earlier one is COMPLETED', async () => {
    await repo.save(TenantPurgeJob.create({ tenantId: 't-1', reason: 'SUSPENSION_AGE', now: NOW }));
    await repo.save(TenantPurgeJob.create({ tenantId: 't-2', reason: 'SUSPENSION_AGE', now: NOW }));
    const done = new TenantPurgeJobBuilder().withTenantId('t-3').withStatus('COMPLETED').build();
    repo.saved.push(done);

    await expect(
      repo.save(TenantPurgeJob.create({ tenantId: 't-3', reason: 'OPERATOR_REQUEST', now: NOW })),
    ).resolves.toBeUndefined();
  });

  it('findLatestByTenant returns the newest (requestedAt, id) of that tenant only', async () => {
    const older = new TenantPurgeJobBuilder()
      .withTenantId('t-1')
      .withStatus('COMPLETED')
      .withRequestedAt(new Date('2026-01-01T00:00:00Z'))
      .build();
    const newer = new TenantPurgeJobBuilder()
      .withTenantId('t-1')
      .withRequestedAt(new Date('2026-06-01T00:00:00Z'))
      .build();
    const other = new TenantPurgeJobBuilder()
      .withTenantId('t-2')
      .withRequestedAt(new Date('2026-12-01T00:00:00Z'))
      .build();
    repo.saved.push(older, newer, other);

    expect((await repo.findLatestByTenant('t-1'))?.id).toBe(newer.id);
    expect(await repo.findLatestByTenant('t-9')).toBeNull();
  });

  it("findByIdForUpdate never returns another tenant's job", async () => {
    const job = new TenantPurgeJobBuilder().withTenantId('t-1').build();
    repo.saved.push(job);

    expect(await repo.findByIdForUpdate('t-1', job.id)).toBe(job);
    expect(await repo.findByIdForUpdate('t-2', job.id)).toBeNull();
  });

  it('save marks the job persisted', async () => {
    const job = TenantPurgeJob.create({ tenantId: 't-1', reason: 'SUSPENSION_AGE', now: NOW });

    await repo.save(job);

    expect(job.isNew).toBe(false);
  });
});
