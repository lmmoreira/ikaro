import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, QueryFailedError, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { runInNewTransaction } from '../../../../shared/infrastructure/run-in-new-transaction';
import { CLOCK, IClock } from '../../../../shared/ports/clock.port';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { ITenantPurgeJobRepository } from '../../application/ports/tenant-purge-job-repository.port';
import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { TenantPurgeJobEntity } from '../entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../entities/tenant-purge-step.entity';
import {
  tenantPurgeJobToDomain,
  tenantPurgeJobToEntity,
  tenantPurgeJobUpdateSet,
  tenantPurgeStepToEntity,
} from './typeorm-tenant-purge-job.mapper';

const IN_FLIGHT_UNIQUE_INDEX = 'UQ_billing_tenant_purge_jobs_in_flight';

@Injectable()
export class TypeOrmTenantPurgeJobRepository implements ITenantPurgeJobRepository {
  constructor(
    @InjectRepository(TenantPurgeJobEntity)
    private readonly repo: Repository<TenantPurgeJobEntity>,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async findLatestByTenant(tenantId: string): Promise<TenantPurgeJob | null> {
    const manager = getActiveEntityManager() ?? this.repo.manager;
    const entity = await manager.findOne(TenantPurgeJobEntity, {
      where: { tenantId },
      order: { requestedAt: 'DESC', id: 'DESC' },
    });
    return entity ? this.hydrate(manager, entity) : null;
  }

  // One page of the owner's list: the newest job per tenant (DISTINCT ON, ordered like
  // `findLatestByTenant`), then every step of those jobs in one more read, paired by (tenant, job).
  async findLatestByTenantIds(tenantIds: readonly string[]): Promise<TenantPurgeJob[]> {
    if (tenantIds.length === 0) return [];
    const manager = getActiveEntityManager() ?? this.repo.manager;
    const jobs = await manager
      .createQueryBuilder(TenantPurgeJobEntity, 'job')
      .distinctOn(['job.tenantId'])
      .where('job.tenantId IN (:...tenantIds)', { tenantIds })
      .orderBy('job.tenantId')
      .addOrderBy('job.requestedAt', 'DESC')
      .addOrderBy('job.id', 'DESC')
      .getMany();
    if (jobs.length === 0) return [];
    const steps = await manager.find(TenantPurgeStepEntity, {
      where: { tenantId: In(jobs.map((j) => j.tenantId)), jobId: In(jobs.map((j) => j.id)) },
      order: { completedAt: 'ASC', participant: 'ASC' },
    });
    return jobs.map((job) =>
      tenantPurgeJobToDomain(
        job,
        steps.filter((s) => s.tenantId === job.tenantId && s.jobId === job.id),
      ),
    );
  }

  // No lock: the participant admission (M27-S04) reads status and steps and takes lock P-K1 on its
  // own work row afterwards; the job's status changes only under B-J1.
  async findById(tenantId: string, id: string): Promise<TenantPurgeJob | null> {
    const manager = getActiveEntityManager() ?? this.repo.manager;
    const entity = await manager.findOne(TenantPurgeJobEntity, { where: { tenantId, id } });
    return entity ? this.hydrate(manager, entity) : null;
  }

  // B-J1: the job row is locked first, then its steps are read in the same transaction (safe,
  // every writer takes the row lock before it touches a step).
  async findByIdForUpdate(tenantId: string, id: string): Promise<TenantPurgeJob | null> {
    const manager = getActiveEntityManager();
    if (!manager) {
      throw new Error('findByIdForUpdate must be called inside an active transaction');
    }
    const entity = await manager.findOne(TenantPurgeJobEntity, {
      where: { tenantId, id },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? this.hydrate(manager, entity) : null;
  }

  async save(job: TenantPurgeJob): Promise<void> {
    // Every save stamps `updated_at` from the injected clock, the same one the work rows use, so the
    // stall comparison (`TenantPurgeJob.isStalled`) never mixes two time sources.
    const savedAt = this.clock.now();
    const manager = getActiveEntityManager();
    if (manager) {
      await this.persist(manager, job, savedAt);
    } else {
      await runInNewTransaction(this.repo.manager, (tx) => this.persist(tx, job, savedAt));
    }
    job.markPersisted(savedAt);
  }

  private async persist(manager: EntityManager, job: TenantPurgeJob, savedAt: Date): Promise<void> {
    const entity = tenantPurgeJobToEntity(job, savedAt);
    if (job.isNew) {
      await this.insertJob(manager, entity);
    } else {
      await manager
        .createQueryBuilder()
        .update(TenantPurgeJobEntity)
        .set(tenantPurgeJobUpdateSet(entity))
        .where('id = :id', { id: job.id })
        .andWhere('tenant_id = :tenantId', { tenantId: job.tenantId })
        .execute();
    }
    await this.insertSteps(manager, job);
  }

  private async insertJob(manager: EntityManager, entity: TenantPurgeJobEntity): Promise<void> {
    try {
      await manager.insert(TenantPurgeJobEntity, entity);
    } catch (err) {
      const driverError = err instanceof QueryFailedError ? err.driverError : undefined;
      if (driverError?.code === '23505' && driverError.constraint === IN_FLIGHT_UNIQUE_INDEX) {
        throw new PurgeInProgressError();
      }
      throw err;
    }
  }

  // Append-only: a step is written once and never changed, so a step that already exists (a
  // replay) is ignored and the first result wins.
  private async insertSteps(manager: EntityManager, job: TenantPurgeJob): Promise<void> {
    if (job.pendingSteps.length === 0) return;
    // TypeORM's deep-partial insert type cannot express the free-form JSONB `metadata`; the cast
    // is to its own type, as in `typeorm-booking-bulk-insert.helpers.ts`.
    const rows = job.pendingSteps.map((step) =>
      tenantPurgeStepToEntity(job.tenantId, job.id, step),
    ) as QueryDeepPartialEntity<TenantPurgeStepEntity>[];
    await manager
      .createQueryBuilder()
      .insert()
      .into(TenantPurgeStepEntity)
      .values(rows)
      .orIgnore()
      .execute();
  }

  private async hydrate(
    manager: EntityManager,
    entity: TenantPurgeJobEntity,
  ): Promise<TenantPurgeJob> {
    const steps = await manager.find(TenantPurgeStepEntity, {
      where: { tenantId: entity.tenantId, jobId: entity.id },
      order: { completedAt: 'ASC', participant: 'ASC' },
    });
    return tenantPurgeJobToDomain(entity, steps);
  }
}
