import { DomainEvent } from '../../../../shared/domain/domain-event';
import type { SuspensionReason } from '../subscription.types';

interface TenantPurgeWarningData extends Record<string, unknown> {
  /** Unique per deadline revision and threshold. */
  noticeId: string;
  subscriptionId: string;
  /** ISO-8601 UTC: the start of the suspension episode the warning belongs to. */
  suspendedAt: string;
  /** 30 or 7. */
  daysBefore: number;
  /** ISO-8601 UTC: the earliest date the clean-up may begin. */
  purgeAt: string;
  suspensionReason: SuspensionReason | null;
  /** The billing email, resolved by Billing; `null` falls back to the managers. */
  recipientEmail: string | null;
}

/** The suspended tenant's data will be purged soon (docs/DOMAIN_EVENTS.md § TenantPurgeWarning). Emitted by S22. */
export class TenantPurgeWarning extends DomainEvent<TenantPurgeWarningData> {
  readonly eventVersion = 1;
  readonly data: TenantPurgeWarningData;

  constructor(tenantId: string, correlationId: string, data: TenantPurgeWarningData) {
    super(tenantId, correlationId);
    this.data = data;
  }
}
