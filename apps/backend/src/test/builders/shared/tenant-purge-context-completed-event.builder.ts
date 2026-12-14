import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { TenantPurgeContextCompleted } from '../../../shared/purge/events/tenant-purge-context-completed.event';
import type { PurgeParticipant } from '../../../shared/purge/purge-participants';

export class TenantPurgeContextCompletedEventBuilder {
  private tenantId = uuidv7();
  private correlationId = 'corr-purge-completed-1';
  private purgeJobId = uuidv7();
  private participant: PurgeParticipant = 'BOOKING';
  private completedAt = new Date(Date.now() - 30_000);
  private counts: Record<string, number> = { bookings: 3 };
  private metadata: Record<string, unknown> | undefined;

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withCorrelationId(correlationId: string): this {
    this.correlationId = correlationId;
    return this;
  }

  withPurgeJobId(purgeJobId: string): this {
    this.purgeJobId = purgeJobId;
    return this;
  }

  withParticipant(participant: PurgeParticipant): this {
    this.participant = participant;
    return this;
  }

  withCompletedAt(completedAt: Date): this {
    this.completedAt = completedAt;
    return this;
  }

  withCounts(counts: Record<string, number>): this {
    this.counts = counts;
    return this;
  }

  withMetadata(metadata: Record<string, unknown>): this {
    this.metadata = metadata;
    return this;
  }

  build(): TenantPurgeContextCompleted {
    return new TenantPurgeContextCompleted(this.tenantId, this.correlationId, {
      purgeJobId: this.purgeJobId,
      participant: this.participant,
      completedAt: this.completedAt.toISOString(),
      counts: this.counts,
      ...(this.metadata ? { metadata: this.metadata } : {}),
    });
  }
}
