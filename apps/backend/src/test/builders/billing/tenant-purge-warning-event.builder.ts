import { TenantPurgeWarning } from '../../../contexts/billing/domain/events/tenant-purge-warning.event';
import type { SuspensionReason } from '../../../contexts/billing/domain/subscription.types';
import { uuidv7 } from '../../../shared/domain/uuid-v7';

export class TenantPurgeWarningEventBuilder {
  private tenantId = uuidv7();
  private correlationId = 'corr-purge-warning-1';
  private noticeId = uuidv7();
  private subscriptionId = uuidv7();
  private suspendedAt = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
  private daysBefore = 30;
  private purgeAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  private suspensionReason: SuspensionReason | null = 'NON_PAYMENT';
  private recipientEmail: string | null = 'billing@example.test';

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withCorrelationId(correlationId: string): this {
    this.correlationId = correlationId;
    return this;
  }

  withNoticeId(noticeId: string): this {
    this.noticeId = noticeId;
    return this;
  }

  withSubscriptionId(subscriptionId: string): this {
    this.subscriptionId = subscriptionId;
    return this;
  }

  withSuspendedAt(suspendedAt: Date): this {
    this.suspendedAt = suspendedAt;
    return this;
  }

  withDaysBefore(daysBefore: number): this {
    this.daysBefore = daysBefore;
    return this;
  }

  withPurgeAt(purgeAt: Date): this {
    this.purgeAt = purgeAt;
    return this;
  }

  withSuspensionReason(suspensionReason: SuspensionReason | null): this {
    this.suspensionReason = suspensionReason;
    return this;
  }

  withRecipientEmail(recipientEmail: string | null): this {
    this.recipientEmail = recipientEmail;
    return this;
  }

  build(): TenantPurgeWarning {
    return new TenantPurgeWarning(this.tenantId, this.correlationId, {
      noticeId: this.noticeId,
      subscriptionId: this.subscriptionId,
      suspendedAt: this.suspendedAt.toISOString(),
      daysBefore: this.daysBefore,
      purgeAt: this.purgeAt.toISOString(),
      suspensionReason: this.suspensionReason,
      recipientEmail: this.recipientEmail,
    });
  }
}
