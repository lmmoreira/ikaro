import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { BatchEraser } from '../../../../shared/purge/batch-eraser';
import { PURGE_TIME_BUDGET_MS } from '../../../../shared/purge/tenant-purge-kit.constants';
import { TenantPurgeCompletionPublisher } from '../../../../shared/purge/tenant-purge-completion.publisher';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import { TenantPurgeWorkTransitions } from '../../../../shared/purge/tenant-purge-work.transitions';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { InMemoryTenantPurgeDispatchValidator } from '../../../../test/infrastructure/in-memory-tenant-purge-dispatch-validator';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import {
  PurgeTenantStorageUseCase,
  STORAGE_BATCH_MARGIN_MS,
  STORAGE_BATCH_SIZE,
  STORAGE_MAX_BATCHES,
  STORAGE_VERIFY_MAX_PASSES,
} from './purge-tenant-storage.use-case';

function build() {
  const txManager = new InMemoryTransactionManager();
  const outbox = new InMemoryOutboxPublisher(txManager);
  const workRepo = new InMemoryTenantPurgeWorkRepository();
  const clock = new AdvanceableClock(new Date('2026-12-01T10:00:00.000Z'));
  const validator = new InMemoryTenantPurgeDispatchValidator();
  const transitions = new TenantPurgeWorkTransitions(
    txManager,
    workRepo,
    clock,
    outbox,
    new TenantPurgeCompletionPublisher(outbox),
  );
  const work = new TenantPurgeWorkService(
    validator,
    txManager,
    workRepo,
    clock,
    transitions,
    new BatchEraser(),
  );
  const storage = new InMemoryStorageService();
  const useCase = new PurgeTenantStorageUseCase(work, storage);
  return { useCase, storage, workRepo, outbox, clock, validator };
}

type World = ReturnType<typeof build>;

const JOB_ID = 'job-1';
const input = (tenantId: string) => ({
  tenantId,
  purgeJobId: JOB_ID,
  correlationId: 'corr-1',
  reason: 'OPERATOR_REQUEST' as const,
});

function workRow(world: World, tenantId: string) {
  return world.workRepo.get({ tenantId, jobId: JOB_ID, participant: 'STORAGE' });
}

function seedTenant(world: World, tenantId: string, perFolder = 2) {
  for (let index = 0; index < perFolder; index++) {
    world.storage.markAsUploaded(`tenants/${tenantId}/bookings/b${index}/photo.jpg`, 'private');
    world.storage.markAsUploaded(`tenants/${tenantId}/hotsite/hero${index}.jpg`, 'public');
    world.storage.markAsUploaded(`tmp/${tenantId}/upload${index}.jpg`, 'private');
  }
}

function completion(world: World): TenantPurgeContextCompleted | undefined {
  return world.outbox.published.find(
    (event): event is TenantPurgeContextCompleted => event instanceof TenantPurgeContextCompleted,
  );
}

describe('PurgeTenantStorageUseCase', () => {
  it('deletes all three folders until empty and reports counts per bucket and folder', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedTenant(world, tenantId, 3);

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(world.storage.objectsIn('private')).toEqual([]);
    expect(world.storage.objectsIn('public')).toEqual([]);
    expect(completion(world)?.data).toMatchObject({
      participant: 'STORAGE',
      counts: { gcs_private_tenants: 3, gcs_public_tenants: 3, gcs_private_tmp: 3 },
    });
  });

  it('completes with zero counts when the tenant has no stored objects', async () => {
    const world = build();
    const tenantId = uuidv7();

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(completion(world)?.data.counts).toEqual({});
  });

  it('never calls storage with a prefix outside this tenant', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedTenant(world, tenantId);

    await world.useCase.execute(input(tenantId));

    expect(world.storage.deletePrefixCalls.length).toBeGreaterThan(0);
    for (const call of world.storage.deletePrefixCalls) {
      expect([`tenants/${tenantId}/`, `tmp/${tenantId}/`]).toContain(call.prefix);
      expect(call.maxObjects).toBe(STORAGE_BATCH_SIZE);
    }
    // tmp/ exists in the private bucket only
    expect(
      world.storage.deletePrefixCalls.filter(
        (call) => call.prefix.startsWith('tmp/') && call.bucket !== 'private',
      ),
    ).toEqual([]);
  });

  it("leaves another tenant's objects in both buckets and tmp/ untouched", async () => {
    const world = build();
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    seedTenant(world, tenantA);
    seedTenant(world, tenantB);

    await world.useCase.execute(input(tenantA));

    expect(world.storage.objectsIn('private').every((path) => path.includes(tenantB))).toBe(true);
    expect(world.storage.objectsIn('private')).toHaveLength(4);
    expect(world.storage.objectsIn('public')).toHaveLength(2);
  });

  it('stops before a batch that would not fit the time budget, counts what it deleted and continues', async () => {
    const world = build();
    const tenantId = uuidv7();
    for (let index = 0; index < STORAGE_BATCH_SIZE + 5; index++) {
      world.storage.markAsUploaded(`tenants/${tenantId}/bookings/b/photo${index}.jpg`, 'private');
    }
    world.storage.markAsUploaded(`tenants/${tenantId}/hotsite/hero.jpg`, 'public');
    const deletePrefix = world.storage.deletePrefix.bind(world.storage);
    let spent = false;
    world.storage.deletePrefix = async (prefix, bucket, max) => {
      const result = await deletePrefix(prefix, bucket, max);
      if (!spent) {
        spent = true;
        world.clock.advanceMs(PURGE_TIME_BUDGET_MS - STORAGE_BATCH_MARGIN_MS + 1);
      }
      return result;
    };

    const first = await world.useCase.execute(input(tenantId));

    expect(first).toEqual({ status: 'CONTINUED' });
    expect(workRow(world, tenantId)?.completedAt).toBeNull();
    expect(workRow(world, tenantId)?.counts).toEqual({ gcs_private_tenants: STORAGE_BATCH_SIZE });

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'COMPLETED' });
    expect(completion(world)?.data.counts).toMatchObject({
      gcs_private_tenants: STORAGE_BATCH_SIZE + 5,
      gcs_public_tenants: 1,
    });
  });

  it('deletes an object found on the verification pass and repeats until the folders are empty', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedTenant(world, tenantId, 1);
    const deletePrefix = world.storage.deletePrefix.bind(world.storage);
    let lateWritten = false;
    world.storage.deletePrefix = async (prefix, bucket, max) => {
      const result = await deletePrefix(prefix, bucket, max);
      // The first time the last folder reports empty, a write lands in the first one.
      if (!lateWritten && prefix.startsWith('tmp/') && result.listed === 0) {
        lateWritten = true;
        world.storage.markAsUploaded(`tenants/${tenantId}/bookings/late/photo.jpg`, 'private');
      }
      return result;
    };

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(world.storage.objectsIn('private')).toEqual([]);
    expect(completion(world)?.data.counts).toMatchObject({ gcs_private_tenants: 2 });
  });

  it('fails after the verification pass cap when objects keep appearing', async () => {
    const world = build();
    const tenantId = uuidv7();
    const calls = new Map<string, number>();
    // Per folder: empty on the initial drain, then one object on every verification pass.
    world.storage.deletePrefix = async (prefix, bucket) => {
      const key = `${bucket}:${prefix}`;
      const count = (calls.get(key) ?? 0) + 1;
      calls.set(key, count);
      const found = count % 2 === 0 ? 1 : 0;
      return { listed: found, deleted: found };
    };

    await expect(world.useCase.execute(input(tenantId))).rejects.toThrow(
      new TenantPurgeEraserExhaustedError(STORAGE_VERIFY_MAX_PASSES),
    );
    expect(completion(world)).toBeUndefined();
  });

  it('bounds its own outer loop: a folder that never empties fails past the cap', async () => {
    const world = build();
    const tenantId = uuidv7();
    let calls = 0;
    world.storage.deletePrefix = async () => {
      calls++;
      return { listed: 1, deleted: 1 };
    };

    await expect(world.useCase.execute(input(tenantId))).rejects.toThrow(
      new TenantPurgeEraserExhaustedError(STORAGE_MAX_BATCHES),
    );
    expect(calls).toBe(STORAGE_MAX_BATCHES);
  });

  it('lets a storage error propagate and records no completion', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.storage.deletePrefix = async () => {
      throw new Error('gcs unavailable');
    };

    await expect(world.useCase.execute(input(tenantId))).rejects.toThrow('gcs unavailable');
    expect(completion(world)).toBeUndefined();
  });

  it('replays a completed step with its original counts and never touches storage again', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedTenant(world, tenantId);
    await world.useCase.execute(input(tenantId));
    const callsAfterFirst = world.storage.deletePrefixCalls.length;

    const replay = await world.useCase.execute(input(tenantId));

    expect(replay).toEqual({ status: 'REPLAYED' });
    expect(world.storage.deletePrefixCalls).toHaveLength(callsAfterFirst);
    const completions = world.outbox.published.filter(
      (event) => event instanceof TenantPurgeContextCompleted,
    );
    expect(completions).toHaveLength(2);
    expect((completions[1] as TenantPurgeContextCompleted).data.counts).toEqual(
      (completions[0] as TenantPurgeContextCompleted).data.counts,
    );
  });

  it('deletes nothing when the dispatch is refused', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedTenant(world, tenantId);
    world.validator.refuseWith('JOB_NOT_ACTIVE');

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'REFUSED', reason: 'JOB_NOT_ACTIVE' });
    expect(world.storage.deletePrefixCalls).toEqual([]);
    expect(world.storage.objectsIn('private')).toHaveLength(4);
  });

  it('counts only the objects its own call removed, not ones that vanished after the listing', async () => {
    const world = build();
    const tenantId = uuidv7();
    for (let index = 0; index < 4; index++) {
      world.storage.markAsUploaded(`tenants/${tenantId}/bookings/b/photo${index}.jpg`, 'private');
    }
    const deletePrefix = world.storage.deletePrefix.bind(world.storage);
    let first = true;
    world.storage.deletePrefix = async (prefix, bucket, max) => {
      const result = await deletePrefix(prefix, bucket, max);
      if (first && result.listed > 0) {
        first = false;
        return { listed: result.listed, deleted: result.deleted - 3 };
      }
      return result;
    };

    await world.useCase.execute(input(tenantId));

    expect(completion(world)?.data.counts).toMatchObject({ gcs_private_tenants: 1 });
  });
});
