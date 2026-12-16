import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { TenantPurgeWorkEntity } from '../../../shared/infrastructure/purge/tenant-purge-work.entity';
import type { PurgeParticipant } from '../../../shared/purge/purge-participants';

export class TenantPurgeWorkEntityBuilder {
  private tenantId = '10000000-0000-4000-8000-000000000001';
  private jobId = uuidv7();
  private participant: PurgeParticipant = 'BOOKING';
  private counts: Record<string, number> = {};
  private leaseGeneration = '0';
  private leaseExpiresAt: Date | null = null;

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

  withCounts(counts: Record<string, number>): this {
    this.counts = counts;
    return this;
  }

  withLeaseGeneration(generation: number): this {
    this.leaseGeneration = String(generation);
    return this;
  }

  withLease(generation: number, expiresAt: Date | null): this {
    this.withLeaseGeneration(generation);
    this.leaseExpiresAt = expiresAt;
    return this;
  }

  build(): TenantPurgeWorkEntity {
    const entity = new TenantPurgeWorkEntity();
    entity.tenantId = this.tenantId;
    entity.jobId = this.jobId;
    entity.participant = this.participant;
    entity.counts = this.counts;
    entity.unknownOutcomes = {};
    entity.checkpoint = {};
    entity.leaseGeneration = this.leaseGeneration;
    entity.leaseExpiresAt = this.leaseExpiresAt;
    entity.nextDueAt = null;
    entity.result = null;
    entity.completedAt = null;
    return entity;
  }
}
