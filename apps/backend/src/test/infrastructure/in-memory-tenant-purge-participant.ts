import { uuidv7 } from '../../shared/domain/uuid-v7';
import type { IOutboxPublisher } from '../../shared/ports/outbox-publisher.port';
import { TenantPurgeContextCompleted } from '../../shared/purge/events/tenant-purge-context-completed.event';
import type { PurgeParticipant } from '../../shared/purge/purge-participants';
import type {
  TenantPurgeCounts,
  TenantPurgeMetadata,
} from '../../shared/purge/tenant-purge-work.types';
import type { TenantPurgePhaseEvent } from '../../shared/purge/tenant-purge-participant.handler';

/**
 * A participant double for coordinator and handler specs (M27-S04): on a purge phase event it
 * records the delivery and, unless told to fail, publishes `TenantPurgeContextCompleted` for its
 * participant with the configured counts, without erasing anything.
 */
export class InMemoryTenantPurgeParticipant {
  readonly received: TenantPurgePhaseEvent[] = [];
  private counts: TenantPurgeCounts = {};
  private metadata: TenantPurgeMetadata | undefined;
  private failure: Error | null = null;

  constructor(
    readonly participant: PurgeParticipant,
    private readonly outbox: IOutboxPublisher,
  ) {}

  completeWith(counts: TenantPurgeCounts, metadata?: TenantPurgeMetadata): this {
    this.counts = counts;
    this.metadata = metadata;
    this.failure = null;
    return this;
  }

  failWith(error: Error): this {
    this.failure = error;
    return this;
  }

  async handle(event: TenantPurgePhaseEvent): Promise<void> {
    this.received.push(event);
    if (this.failure) throw new Error(`[${this.participant}] ${this.failure.message}`);
    await this.outbox.publish(
      new TenantPurgeContextCompleted(event.tenantId, event.correlationId || uuidv7(), {
        purgeJobId: event.data.purgeJobId,
        participant: this.participant,
        completedAt: new Date().toISOString(),
        counts: this.counts,
        ...(this.metadata ? { metadata: this.metadata } : {}),
      }),
    );
  }
}
