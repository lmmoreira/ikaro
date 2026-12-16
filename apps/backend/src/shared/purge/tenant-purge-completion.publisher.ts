import { Inject, Injectable } from '@nestjs/common';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../ports/outbox-publisher.port';
import { TenantPurgeContextCompleted } from './events/tenant-purge-context-completed.event';
import { PURGE_RESULT_MAX_BYTES } from './tenant-purge-kit.constants';
import type { PublishTenantPurgeCompletionInput } from './tenant-purge-work.types';
import { assertBoundedObject, assertCounts } from './tenant-purge-work.values';

/**
 * Publishes `TenantPurgeContextCompleted` through `IOutboxPublisher.publish(envelope)`, inside the
 * caller's transaction (not `IDomainEventPublisher`: there is no aggregate). Billing stores
 * `{ counts, metadata }` under `tenant_purge_steps.metadata`. A completed replay calls this again
 * with the stored result: the event ID is new, the counts and metadata are the original ones.
 */
@Injectable()
export class TenantPurgeCompletionPublisher {
  constructor(@Inject(OUTBOX_PUBLISHER) private readonly outbox: IOutboxPublisher) {}

  async publish(input: PublishTenantPurgeCompletionInput): Promise<void> {
    assertCounts(input.counts);
    if (input.metadata != null) {
      assertBoundedObject('metadata', input.metadata, PURGE_RESULT_MAX_BYTES);
    }
    const event = new TenantPurgeContextCompleted(input.tenantId, input.correlationId, {
      purgeJobId: input.jobId,
      participant: input.participant,
      completedAt: input.completedAt.toISOString(),
      counts: input.counts,
      ...(input.metadata != null ? { metadata: input.metadata } : {}),
    });
    await this.outbox.publish(event);
  }
}
