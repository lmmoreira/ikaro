import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_ACCESS_PORT,
  type TenantAccessPort,
} from '../../../../../shared/ports/tenant-access.port';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import { SendTenantPurgeWarningNotificationDto } from '../../dtos/send-tenant-purge-warning-notification.dto';
import {
  BaseBillingNotificationUseCase,
  BillingEmailResult,
} from '../base-billing-notification.use-case';

export interface SendTenantPurgeWarningNotificationUseCaseInput {
  tenantId: SendTenantPurgeWarningNotificationDto['tenantId'];
  eventId: SendTenantPurgeWarningNotificationDto['eventId'];
  correlationId: SendTenantPurgeWarningNotificationDto['correlationId'];
  purgeAt: SendTenantPurgeWarningNotificationDto['purgeAt'];
  daysBefore: SendTenantPurgeWarningNotificationDto['daysBefore'];
  recipientEmail: SendTenantPurgeWarningNotificationDto['recipientEmail'];
}
export type SendTenantPurgeWarningNotificationUseCaseResult = BillingEmailResult;

// The seven-day clean-up warning (UC-132 step 1): one text for every suspension reason. It is sent
// only while the tenant is still suspended: a tenant reactivated or paid since the mark (a late or
// redelivered event) gets nothing, and the delivery gate drops the event once a purge is requested
// (`skipWhenPurging`). This use case is the one Billing send that reads Billing's access answer, so
// it adds that one port beside the nine the base injects.
@Injectable()
export class SendTenantPurgeWarningNotificationUseCase extends BaseBillingNotificationUseCase {
  // Property injection: a constructor of its own would pass ten parameters through to the base
  // (S107), and Nest already reads the nine base tokens from `BaseBillingNotificationUseCase`.
  @Inject(TENANT_ACCESS_PORT) private readonly tenantAccess!: TenantAccessPort;

  async execute(
    input: SendTenantPurgeWarningNotificationUseCaseInput,
  ): Promise<SendTenantPurgeWarningNotificationUseCaseResult> {
    const access = await this.tenantAccess.getAccess(input.tenantId);
    // A failed lookup answers "operational, degraded"; acknowledging it would drop a warning the sweep
    // will not issue again (its mark is already set), so the delivery fails and is retried.
    if (access.degraded) {
      throw new Error('Billing access lookup degraded: the purge warning is retried');
    }
    if (access.operational) {
      this.logger.log('Purge warning skipped: the tenant is no longer suspended', {
        tenantId: input.tenantId,
        eventId: input.eventId,
        correlationId: input.correlationId,
      });
      return { emailSent: false };
    }
    const emailSent = await this.sendBillingEmail({
      key: NotificationTemplateKey.TENANT_PURGE_WARNING,
      dto: input,
      recipientEmail: input.recipientEmail,
      buildVariables: (ctx) => ({
        tenantName: ctx.tenantName,
        purgeDate: ctx.instantDate(input.purgeAt),
        daysBefore: String(input.daysBefore),
        billingUrl: ctx.billingUrl,
      }),
    });
    return { emailSent };
  }
}
