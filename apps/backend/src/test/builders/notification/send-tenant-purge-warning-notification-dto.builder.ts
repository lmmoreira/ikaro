import { SendTenantPurgeWarningNotificationDto } from '../../../contexts/notification/application/dtos/send-tenant-purge-warning-notification.dto';

export class SendTenantPurgeWarningNotificationDtoBuilder {
  private tenantId = 'aaaaaaaa-0000-4000-8000-000000002701';
  private eventId = 'eeeeeeee-0000-4000-8000-000000002701';
  private correlationId = 'corr-0000-4000-8000-000000002701';
  // Relative to now, never a calendar date (docs/ENGINEERING_RULES_TESTING.md).
  private purgeAt: string = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  private readonly daysBefore = 7;
  private recipientEmail: string | null = 'billing@example.test';

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withEventId(eventId: string): this {
    this.eventId = eventId;
    return this;
  }

  withCorrelationId(correlationId: string): this {
    this.correlationId = correlationId;
    return this;
  }

  withPurgeAt(purgeAt: string): this {
    this.purgeAt = purgeAt;
    return this;
  }

  withRecipientEmail(recipientEmail: string | null): this {
    this.recipientEmail = recipientEmail;
    return this;
  }

  build(): SendTenantPurgeWarningNotificationDto {
    return {
      tenantId: this.tenantId,
      eventId: this.eventId,
      correlationId: this.correlationId,
      purgeAt: this.purgeAt,
      daysBefore: this.daysBefore,
      recipientEmail: this.recipientEmail,
    };
  }
}
