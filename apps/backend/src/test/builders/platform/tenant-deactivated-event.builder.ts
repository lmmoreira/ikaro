import { TenantDeactivated } from '../../../contexts/platform/domain/events/tenant-deactivated.event';
import { uuidv7 } from '../../../shared/domain/uuid-v7';

export class TenantDeactivatedEventBuilder {
  private tenantId = uuidv7();
  private correlationId = 'corr-deactivated-1';
  private deactivationId = uuidv7();

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withCorrelationId(correlationId: string): this {
    this.correlationId = correlationId;
    return this;
  }

  withDeactivationId(deactivationId: string): this {
    this.deactivationId = deactivationId;
    return this;
  }

  build(): TenantDeactivated {
    return new TenantDeactivated(this.tenantId, this.correlationId, {
      deactivationId: this.deactivationId,
    });
  }
}
