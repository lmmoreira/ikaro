import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { TenantPurgeRequested } from '../../../shared/purge/events/tenant-purge-requested.event';
import type { PurgeReason } from '../../../shared/purge/purge-reason';

export class TenantPurgeRequestedEventBuilder {
  private tenantId = uuidv7();
  private correlationId = 'corr-purge-requested-1';
  private purgeJobId = uuidv7();
  private reason: PurgeReason = 'OPERATOR_REQUEST';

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

  withReason(reason: PurgeReason): this {
    this.reason = reason;
    return this;
  }

  build(): TenantPurgeRequested {
    return new TenantPurgeRequested(this.tenantId, this.correlationId, {
      purgeJobId: this.purgeJobId,
      reason: this.reason,
    });
  }
}
