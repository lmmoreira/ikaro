import { uuidv7 } from '../../../shared/domain/uuid-v7';
import type { PurgeParticipant } from '../../../shared/purge/purge-participants';
import type {
  TenantPurgeCounts,
  TenantPurgeWorkRecord,
  TenantPurgeWorkResult,
} from '../../../shared/purge/tenant-purge-work.types';

/** A `shared.tenant_purge_work` row. Dates default relative to `Date.now()`, never a calendar date. */
export class TenantPurgeWorkRecordBuilder {
  private tenantId = '10000000-0000-4000-8000-000000000001';
  private jobId = uuidv7();
  private participant: PurgeParticipant = 'BOOKING';
  private counts: TenantPurgeCounts = {};
  private unknownOutcomes: Record<string, unknown> = {};
  private checkpoint: Record<string, unknown> = {};
  private leaseGeneration = 0;
  private leaseExpiresAt: Date | null = null;
  private nextDueAt: Date | null = null;
  private result: TenantPurgeWorkResult | null = null;
  private completedAt: Date | null = null;

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withJobId(jobId: string): this {
    this.jobId = jobId;
    return this;
  }

  withParticipant(participant: PurgeParticipant): this {
    this.participant = participant;
    return this;
  }

  withCounts(counts: TenantPurgeCounts): this {
    this.counts = counts;
    return this;
  }

  withUnknownOutcomes(unknownOutcomes: Record<string, unknown>): this {
    this.unknownOutcomes = unknownOutcomes;
    return this;
  }

  withCheckpoint(checkpoint: Record<string, unknown>): this {
    this.checkpoint = checkpoint;
    return this;
  }

  withLeaseGeneration(generation: number): this {
    this.leaseGeneration = generation;
    return this;
  }

  withLease(generation: number, expiresInMs: number): this {
    this.withLeaseGeneration(generation);
    this.leaseExpiresAt = new Date(Date.now() + expiresInMs);
    this.nextDueAt = this.leaseExpiresAt;
    return this;
  }

  withCompleted(result: TenantPurgeWorkResult): this {
    this.result = result;
    this.completedAt = new Date(Date.now() - 1000);
    this.leaseExpiresAt = null;
    this.nextDueAt = null;
    return this;
  }

  build(): TenantPurgeWorkRecord {
    return {
      tenantId: this.tenantId,
      jobId: this.jobId,
      participant: this.participant,
      counts: this.counts,
      unknownOutcomes: this.unknownOutcomes,
      checkpoint: this.checkpoint,
      leaseGeneration: this.leaseGeneration,
      leaseExpiresAt: this.leaseExpiresAt,
      nextDueAt: this.nextDueAt,
      result: this.result,
      completedAt: this.completedAt,
    };
  }
}
