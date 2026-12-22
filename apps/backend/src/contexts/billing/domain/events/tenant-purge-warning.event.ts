import { DomainEvent } from '../../../../shared/domain/domain-event';
import type { SuspensionReason } from '../subscription.types';

interface TenantPurgeWarningData extends Record<string, unknown> {
  subscriptionId: string;
  /** Always 7: the one warning the clean-up sends. */
  daysBefore: number;
  /** ISO-8601 UTC: the earliest date the clean-up may begin. */
  purgeAt: string;
  suspensionReason: SuspensionReason | null;
  /** The billing email, resolved by Billing; `null` falls back to the managers. */
  recipientEmail: string | null;
}

/** The suspended tenant's data will be purged soon (docs/DOMAIN_EVENTS.md § TenantPurgeWarning). Raised by `Subscription.markPurgeWarned`. */
export class TenantPurgeWarning extends DomainEvent<TenantPurgeWarningData> {
  readonly eventVersion = 1;
  readonly data: TenantPurgeWarningData;

  constructor(tenantId: string, correlationId: string, data: TenantPurgeWarningData) {
    super(tenantId, correlationId);
    this.data = data;
  }
}
