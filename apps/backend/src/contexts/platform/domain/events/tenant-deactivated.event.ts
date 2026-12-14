import { DomainEvent } from '../../../../shared/domain/domain-event';

interface TenantDeactivatedData extends Record<string, unknown> {
  deactivationId: string;
}

/**
 * The platform operator deactivated the tenant (docs/DOMAIN_EVENTS.md § TenantDeactivated). No
 * free-text reason ever enters this event. Its only emitter is the operator deactivation (S16).
 */
export class TenantDeactivated extends DomainEvent<TenantDeactivatedData> {
  readonly eventVersion = 1;
  readonly data: TenantDeactivatedData;

  constructor(tenantId: string, correlationId: string, data: TenantDeactivatedData) {
    super(tenantId, correlationId);
    this.data = data;
  }
}
