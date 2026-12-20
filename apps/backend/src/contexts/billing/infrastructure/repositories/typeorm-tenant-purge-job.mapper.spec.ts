import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { TenantPurgeJobEntityBuilder } from '../../../../test/builders/billing';
import { TenantPurgeStepEntityBuilder } from '../../../../test/builders/billing';
import {
  tenantPurgeJobToDomain,
  tenantPurgeJobToEntity,
  tenantPurgeJobUpdateSet,
  tenantPurgeStepToEntity,
} from './typeorm-tenant-purge-job.mapper';

const NOW = new Date('2026-12-14T12:00:00.000Z');

describe('typeorm tenant purge job mapper', () => {
  it('maps the job columns and stamps updated_at with the given time', () => {
    const job = new TenantPurgeJobBuilder().withReason('SELF_SERVICE_DISCARD').build();

    const entity = tenantPurgeJobToEntity(job, NOW);

    expect(entity).toMatchObject({
      id: job.id,
      tenantId: job.tenantId,
      reason: 'SELF_SERVICE_DISCARD',
      status: 'REQUESTED',
      completedAt: null,
      lastError: null,
      updatedAt: NOW,
    });
  });

  it('reads updated_at back into the aggregate', () => {
    const job = new TenantPurgeJobBuilder().build();
    const entity = tenantPurgeJobToEntity(job, NOW);

    expect(tenantPurgeJobToDomain(entity, []).updatedAt).toEqual(NOW);
  });

  it('update set carries only the mutable columns', () => {
    const job = new TenantPurgeJobBuilder()
      .withStatus('FAILED')
      .withLastError('NO_PROGRESS')
      .build();

    const set = tenantPurgeJobUpdateSet(tenantPurgeJobToEntity(job, NOW));

    expect(Object.keys(set).sort()).toEqual(['completedAt', 'lastError', 'status', 'updatedAt']);
    expect(set).toMatchObject({ status: 'FAILED', lastError: 'NO_PROGRESS' });
  });

  it('stores counts and metadata under their own keys', () => {
    const job = new TenantPurgeJobBuilder().withStatus('IN_PROGRESS').build();
    job.recordStep('PROVIDER', NOW, {
      counts: { charges: 3 },
      metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c-1'] },
    });

    const entity = tenantPurgeStepToEntity(job.tenantId, job.id, job.steps[0]);

    expect(entity).toMatchObject({
      tenantId: job.tenantId,
      jobId: job.id,
      participant: 'PROVIDER',
    });
    expect(entity.metadata).toEqual({
      counts: { charges: 3 },
      metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c-1'] },
    });
  });

  it('omits the metadata key when the participant sent none', () => {
    const job = new TenantPurgeJobBuilder().build();
    job.recordStep('BOOKING', NOW, { counts: { bookings: 2 } });

    const entity = tenantPurgeStepToEntity(job.tenantId, job.id, job.steps[0]);

    expect(entity.metadata).toEqual({ counts: { bookings: 2 } });
  });

  it('a metadata key named counts cannot shadow the real counts', () => {
    const job = new TenantPurgeJobBuilder().build();
    job.recordStep('PROVIDER', NOW, { counts: { charges: 3 }, metadata: { counts: 'sneaky' } });

    const entity = tenantPurgeStepToEntity(job.tenantId, job.id, job.steps[0]);
    const back = tenantPurgeJobToDomain(new TenantPurgeJobEntityBuilder().build(), [entity]);

    expect(back.steps[0].counts).toEqual({ charges: 3 });
    expect(back.steps[0].metadata).toEqual({ counts: 'sneaky' });
  });

  it('round-trips a job and its steps through the entities', () => {
    const job = new TenantPurgeJobBuilder().withStatus('IN_PROGRESS').build();
    job.recordStep('STORAGE', NOW, { counts: { objects: 4 }, metadata: { note: 'x' } });
    const stepEntity = tenantPurgeStepToEntity(job.tenantId, job.id, job.steps[0]);

    const back = tenantPurgeJobToDomain(tenantPurgeJobToEntity(job, NOW), [stepEntity]);

    expect(back).toMatchObject({
      id: job.id,
      tenantId: job.tenantId,
      status: 'IN_PROGRESS',
      isNew: false,
    });
    expect(back.steps[0]).toMatchObject({
      participant: 'STORAGE',
      counts: { objects: 4 },
      metadata: { note: 'x' },
    });
    expect(back.pendingSteps).toEqual([]);
  });

  it.each([[null], [{}], [{ counts: 'bad' }], [['array']], [{ counts: { rows: 'x' } }]])(
    'a null or malformed stored payload %j reads back as no counts and no metadata',
    (payload) => {
      const step = new TenantPurgeStepEntityBuilder()
        .withParticipant('BOOKING')
        .withMetadata(payload as Record<string, unknown> | null)
        .build();

      const back = tenantPurgeJobToDomain(new TenantPurgeJobEntityBuilder().build(), [step]);

      expect(back.steps[0].counts).toEqual({});
      expect(back.steps[0].metadata).toBeNull();
    },
  );
});
