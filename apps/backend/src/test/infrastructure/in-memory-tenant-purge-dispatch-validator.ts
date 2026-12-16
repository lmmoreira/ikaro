import type { ITenantPurgeDispatchValidator } from '../../shared/ports/tenant-purge-dispatch-validator.port';
import type {
  TenantPurgeDispatchDecision,
  TenantPurgeDispatchRefusal,
  TenantPurgeDispatchRequest,
} from '../../shared/purge/tenant-purge-work.types';

/** Admits every delivery until told to refuse; records what it was asked. */
export class InMemoryTenantPurgeDispatchValidator implements ITenantPurgeDispatchValidator {
  readonly requests: TenantPurgeDispatchRequest[] = [];
  private refusal: TenantPurgeDispatchRefusal | null = null;

  refuseWith(reason: TenantPurgeDispatchRefusal): void {
    this.refusal = reason;
  }

  async validate(request: TenantPurgeDispatchRequest): Promise<TenantPurgeDispatchDecision> {
    this.requests.push(request);
    return this.refusal ? { admitted: false, reason: this.refusal } : { admitted: true };
  }
}
