import { DomainEvent } from '../../domain/domain-event';

interface TenantPurgeRootRequestedData extends Record<string, unknown> {
  purgeJobId: string;
}

/** The eight non-root participants finished: Platform may erase the tenant row and the slug (docs/DOMAIN_EVENTS.md § TenantPurgeRootRequested). */
export class TenantPurgeRootRequested extends DomainEvent<TenantPurgeRootRequestedData> {
  readonly eventVersion = 1;
  readonly data: TenantPurgeRootRequestedData;

  constructor(tenantId: string, correlationId: string, data: TenantPurgeRootRequestedData) {
    super(tenantId, correlationId);
    this.data = data;
  }
}
