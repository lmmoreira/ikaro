import { Inject, Injectable } from '@nestjs/common';
import {
  APPLICATION_CONFIG,
  IApplicationConfig,
} from '../../../../../shared/ports/application-config.port';
import { IInboxRepository, INBOX_REPOSITORY } from '../../../../../shared/ports/inbox.port';
import {
  TENANT_ACCESS_PORT,
  type TenantAccessPort,
} from '../../../../../shared/ports/tenant-access.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../../shared/ports/transaction-manager.port';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import { SendTenantPurgeWarningNotificationDto } from '../../dtos/send-tenant-purge-warning-notification.dto';
import { ILocalizationPort, LOCALIZATION_PORT } from '../../ports/localization.port';
import {
  INotificationDispatcher,
  NOTIFICATION_DISPATCHER,
} from '../../ports/notification-dispatcher.port';
import {
  INotificationLogRepository,
  NOTIFICATION_LOG_REPOSITORY,
} from '../../ports/notification-log-repository.port';
import {
  INotificationPlatformPort,
  NOTIFICATION_PLATFORM_PORT,
} from '../../ports/notification-platform.port';
import {
  INotificationStaffPort,
  NOTIFICATION_STAFF_PORT,
} from '../../ports/notification-staff.port';
import {
  INotificationTemplateRepository,
  NOTIFICATION_TEMPLATE_REPOSITORY,
} from '../../ports/notification-template-repository.port';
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
// it declares a constructor of its own, passing the nine base ports through.
@Injectable()
export class SendTenantPurgeWarningNotificationUseCase extends BaseBillingNotificationUseCase {
  constructor(
    @Inject(NOTIFICATION_LOG_REPOSITORY) logRepo: INotificationLogRepository,
    @Inject(INBOX_REPOSITORY) inboxRepo: IInboxRepository,
    @Inject(NOTIFICATION_DISPATCHER) dispatcher: INotificationDispatcher,
    @Inject(TRANSACTION_MANAGER) txManager: ITransactionManager,
    @Inject(NOTIFICATION_STAFF_PORT) staffPort: INotificationStaffPort,
    @Inject(NOTIFICATION_PLATFORM_PORT) tenantPort: INotificationPlatformPort,
    @Inject(NOTIFICATION_TEMPLATE_REPOSITORY) templateRepo: INotificationTemplateRepository,
    @Inject(LOCALIZATION_PORT) localizationPort: ILocalizationPort,
    @Inject(APPLICATION_CONFIG) config: IApplicationConfig,
    @Inject(TENANT_ACCESS_PORT) private readonly tenantAccess: TenantAccessPort,
  ) {
    super(
      logRepo,
      inboxRepo,
      dispatcher,
      txManager,
      staffPort,
      tenantPort,
      templateRepo,
      localizationPort,
      config,
    );
  }

  async execute(
    input: SendTenantPurgeWarningNotificationUseCaseInput,
  ): Promise<SendTenantPurgeWarningNotificationUseCaseResult> {
    const access = await this.tenantAccess.getAccess(input.tenantId);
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
