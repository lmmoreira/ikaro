import { TenantPurgeStepEntity } from '../../../contexts/billing/infrastructure/entities/tenant-purge-step.entity';
import { uuidv7 } from '../../../shared/domain/uuid-v7';

/** A `BOOKING` step row with an empty tally; set the job and tenant it belongs to. */
export class TenantPurgeStepEntityBuilder {
  private tenantId = uuidv7();
  private jobId = uuidv7();
  private participant = 'BOOKING';
  private completedAt = new Date(Date.now() - 30_000);
  private metadata: Record<string, unknown> | null = { counts: {} };

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withJobId(jobId: string): this {
    this.jobId = jobId;
    return this;
  }

  withParticipant(participant: string): this {
    this.participant = participant;
    return this;
  }

  withCompletedAt(completedAt: Date): this {
    this.completedAt = completedAt;
    return this;
  }

  withMetadata(metadata: Record<string, unknown> | null): this {
    this.metadata = metadata;
    return this;
  }

  build(): TenantPurgeStepEntity {
    const e = new TenantPurgeStepEntity();
    e.tenantId = this.tenantId;
    e.jobId = this.jobId;
    e.participant = this.participant;
    e.completedAt = this.completedAt;
    e.metadata = this.metadata;
    return e;
  }
}
