import { DomainEvent } from '../../domain/domain-event';
import type { PurgeReason } from '../purge-reason';

interface TenantPurgeRequestedData extends Record<string, unknown> {
  purgeJobId: string;
  reason: PurgeReason;
}

/**
 * A purge job was admitted (or a retry re-requested the participants): every participant except
 * the root erases its own tenant data (docs/DOMAIN_EVENTS.md § TenantPurgeRequested). The event
 * lives in `shared/purge/` because nine participants across seven contexts consume it.
 */
export class TenantPurgeRequested extends DomainEvent<TenantPurgeRequestedData> {
  readonly eventVersion = 1;
  readonly data: TenantPurgeRequestedData;

  constructor(tenantId: string, correlationId: string, data: TenantPurgeRequestedData) {
    super(tenantId, correlationId);
    this.data = data;
  }
}
