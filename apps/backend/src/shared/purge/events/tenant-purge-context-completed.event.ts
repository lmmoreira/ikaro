import { DomainEvent } from '../../domain/domain-event';
import type { PurgeParticipant } from '../purge-participants';

interface TenantPurgeContextCompletedData extends Record<string, unknown> {
  purgeJobId: string;
  participant: PurgeParticipant;
  /** ISO-8601 UTC. */
  completedAt: string;
  /** Rows deleted per table: numbers only, never personal data. */
  counts: Record<string, number>;
  /** Participant-specific, free-form, plain object (PROVIDER: `{ warning, chargeIds }`); no personal data. */
  metadata?: Record<string, unknown>;
}

/** A participant verified its postconditions and finished (docs/DOMAIN_EVENTS.md § TenantPurgeContextCompleted). */
export class TenantPurgeContextCompleted extends DomainEvent<TenantPurgeContextCompletedData> {
  readonly eventVersion = 1;
  readonly data: TenantPurgeContextCompletedData;

  constructor(tenantId: string, correlationId: string, data: TenantPurgeContextCompletedData) {
    super(tenantId, correlationId);
    this.data = data;
  }
}
