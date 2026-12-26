import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { ITenantPurgeWorkRepository } from '../../ports/tenant-purge-work-repository.port';
import type {
  TenantPurgeWorkKey,
  TenantPurgeWorkRecord,
} from '../../purge/tenant-purge-work.types';
import { getActiveEntityManager } from '../transaction-context';
import { TenantPurgeWorkEntity } from './tenant-purge-work.entity';

// The row may not exist yet, and a row lock cannot serialize the creation of an absent row: the
// INSERT is the atomic create-or-get, the FOR UPDATE read that follows takes lock P-K1.
const CREATE_IF_ABSENT_SQL = `
  INSERT INTO "shared"."tenant_purge_work"
    ("tenant_id", "job_id", "participant", "created_at", "updated_at")
  VALUES ($1, $2, $3, $4, $4)
  ON CONFLICT ("tenant_id", "job_id", "participant") DO NOTHING
`;

const SAVE_SQL = `
  UPDATE "shared"."tenant_purge_work" SET
    "counts" = $4::jsonb,
    "unknown_outcomes" = $5::jsonb,
    "checkpoint" = $6::jsonb,
    "lease_generation" = $7,
    "lease_expires_at" = $8,
    "result" = $9::jsonb,
    "completed_at" = $10,
    "updated_at" = $11
  WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = $3
`;

@Injectable()
export class TypeOrmTenantPurgeWorkRepository implements ITenantPurgeWorkRepository {
  constructor(
    @InjectRepository(TenantPurgeWorkEntity)
    private readonly repo: Repository<TenantPurgeWorkEntity>,
  ) {}

  async createIfAbsent(key: TenantPurgeWorkKey, now: Date): Promise<void> {
    const manager = getActiveEntityManager() ?? this.repo.manager;
    await manager.query(CREATE_IF_ABSENT_SQL, [key.tenantId, key.jobId, key.participant, now]);
  }

  async find(key: TenantPurgeWorkKey): Promise<TenantPurgeWorkRecord | null> {
    const manager = getActiveEntityManager() ?? this.repo.manager;
    const entity = await manager.findOne(TenantPurgeWorkEntity, {
      where: { tenantId: key.tenantId, jobId: key.jobId, participant: key.participant },
    });
    return entity ? toRecord(entity) : null;
  }

  async findForUpdate(key: TenantPurgeWorkKey): Promise<TenantPurgeWorkRecord | null> {
    const manager = getActiveEntityManager();
    if (!manager) {
      throw new Error('findForUpdate must be called inside an active transaction');
    }
    const entity = await manager.findOne(TenantPurgeWorkEntity, {
      where: { tenantId: key.tenantId, jobId: key.jobId, participant: key.participant },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? toRecord(entity) : null;
  }

  async latestUpdatedAt(tenantId: string, jobId: string): Promise<Date | null> {
    const manager = getActiveEntityManager() ?? this.repo.manager;
    const row = await manager
      .createQueryBuilder(TenantPurgeWorkEntity, 'work')
      .select('MAX(work.updated_at)', 'latest')
      .where('work.tenant_id = :tenantId', { tenantId })
      .andWhere('work.job_id = :jobId', { jobId })
      .getRawOne<{ latest: Date | null }>();
    return row?.latest ?? null;
  }

  async latestUpdatedAtByJobs(
    jobs: readonly { tenantId: string; jobId: string }[],
  ): Promise<{ tenantId: string; jobId: string; latest: Date }[]> {
    if (jobs.length === 0) return [];
    const manager = getActiveEntityManager() ?? this.repo.manager;
    const rows = await manager
      .createQueryBuilder(TenantPurgeWorkEntity, 'work')
      .select('work.tenant_id', 'tenantId')
      .addSelect('work.job_id', 'jobId')
      .addSelect('MAX(work.updated_at)', 'latest')
      .where('work.tenant_id IN (:...tenantIds)', { tenantIds: jobs.map((j) => j.tenantId) })
      .andWhere('work.job_id IN (:...jobIds)', { jobIds: jobs.map((j) => j.jobId) })
      .groupBy('work.tenant_id')
      .addGroupBy('work.job_id')
      .getRawMany<{ tenantId: string; jobId: string; latest: Date }>();
    // The two IN lists could pair tenant A with tenant B's job id: keep only the asked pairs.
    const asked = new Set(jobs.map((j) => `${j.tenantId}|${j.jobId}`));
    return rows.filter((r) => asked.has(`${r.tenantId}|${r.jobId}`));
  }

  async save(record: TenantPurgeWorkRecord, now: Date): Promise<void> {
    const manager = getActiveEntityManager() ?? this.repo.manager;
    await manager.query(SAVE_SQL, [
      record.tenantId,
      record.jobId,
      record.participant,
      JSON.stringify(record.counts),
      JSON.stringify(record.unknownOutcomes),
      JSON.stringify(record.checkpoint),
      record.leaseGeneration,
      record.leaseExpiresAt,
      record.result === null ? null : JSON.stringify(record.result),
      record.completedAt,
      now,
    ]);
  }
}

function toRecord(entity: TenantPurgeWorkEntity): TenantPurgeWorkRecord {
  return {
    tenantId: entity.tenantId,
    jobId: entity.jobId,
    participant: entity.participant,
    counts: entity.counts,
    unknownOutcomes: entity.unknownOutcomes,
    checkpoint: entity.checkpoint,
    leaseGeneration: Number(entity.leaseGeneration),
    leaseExpiresAt: entity.leaseExpiresAt,
    result: entity.result,
    completedAt: entity.completedAt,
  };
}
