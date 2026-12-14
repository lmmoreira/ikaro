import { TenantPurgeJobEntity } from '../../../contexts/billing/infrastructure/entities/tenant-purge-job.entity';
import { uuidv7 } from '../../../shared/domain/uuid-v7';

/** A `REQUESTED` `OPERATOR_REQUEST` job row, requested a minute ago. */
export class TenantPurgeJobEntityBuilder {
  private id = uuidv7();
  private tenantId = uuidv7();
  private reason = 'OPERATOR_REQUEST';
  private status = 'REQUESTED';
  private requestedAt = new Date(Date.now() - 60_000);
  private completedAt: Date | null = null;
  private lastError: string | null = null;

  withId(id: string): this {
    this.id = id;
    return this;
  }

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withReason(reason: string): this {
    this.reason = reason;
    return this;
  }

  withStatus(status: string): this {
    this.status = status;
    return this;
  }

  withRequestedAt(requestedAt: Date): this {
    this.requestedAt = requestedAt;
    return this;
  }

  withCompletedAt(completedAt: Date | null): this {
    this.completedAt = completedAt;
    return this;
  }

  withLastError(lastError: string | null): this {
    this.lastError = lastError;
    return this;
  }

  build(): TenantPurgeJobEntity {
    const e = new TenantPurgeJobEntity();
    e.id = this.id;
    e.tenantId = this.tenantId;
    e.reason = this.reason;
    e.status = this.status;
    e.requestedAt = this.requestedAt;
    e.completedAt = this.completedAt;
    e.lastError = this.lastError;
    e.updatedAt = new Date();
    return e;
  }
}
