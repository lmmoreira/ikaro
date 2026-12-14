import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { TenantPurgeRootRequested } from '../../../shared/purge/events/tenant-purge-root-requested.event';

export class TenantPurgeRootRequestedEventBuilder {
  private tenantId = uuidv7();
  private correlationId = 'corr-purge-root-1';
  private purgeJobId = uuidv7();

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

  build(): TenantPurgeRootRequested {
    return new TenantPurgeRootRequested(this.tenantId, this.correlationId, {
      purgeJobId: this.purgeJobId,
    });
  }
}
