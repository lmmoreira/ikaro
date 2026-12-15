import { Inject, Injectable } from '@nestjs/common';
import { escapeHtml } from '../../../../../shared/utils/escape-html';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../../shared/ports/tenant-admitted-transaction.port';
import { SendServicePointsEarnedNotificationDto } from '../../dtos/send-service-points-earned-notification.dto';
import { BaseNotificationDto } from '../../dtos/base-notification.dto';
import {
  INotificationCustomerPort,
  NOTIFICATION_CUSTOMER_PORT,
} from '../../ports/notification-customer.port';
import {
  INotificationDispatcher,
  NOTIFICATION_DISPATCHER,
} from '../../ports/notification-dispatcher.port';
import {
  INotificationLogRepository,
  NOTIFICATION_LOG_REPOSITORY,
} from '../../ports/notification-log-repository.port';
import { IInboxRepository, INBOX_REPOSITORY } from '../../../../../shared/ports/inbox.port';
import {
  INotificationTemplateRepository,
  NOTIFICATION_TEMPLATE_REPOSITORY,
} from '../../ports/notification-template-repository.port';
import {
  INotificationPlatformPort,
  NOTIFICATION_PLATFORM_PORT,
} from '../../ports/notification-platform.port';
import { ILocalizationPort, LOCALIZATION_PORT } from '../../ports/localization.port';
import { DEFAULT_LOCALE } from '../../../domain/notification-locale.constants';
import { TemplateVariables } from '../../../domain/notification-template-key.mapping';
import { BaseNotificationUseCase } from '../base-notification.use-case';

const TRIGGER = NotificationTemplateKey.SERVICE_POINTS_EARNED;

export interface SendServicePointsEarnedNotificationUseCaseInput extends BaseNotificationDto {
  customerId: SendServicePointsEarnedNotificationDto['customerId'];
  bookingId: SendServicePointsEarnedNotificationDto['bookingId'];
  totalPointsEarned: SendServicePointsEarnedNotificationDto['totalPointsEarned'];
  earnedAt: SendServicePointsEarnedNotificationDto['earnedAt'];
  lines: SendServicePointsEarnedNotificationDto['lines'];
  currentBalance: SendServicePointsEarnedNotificationDto['currentBalance'];
}

export interface SendServicePointsEarnedNotificationUseCaseResult {
  emailSent: boolean;
}

@Injectable()
export class SendServicePointsEarnedNotificationUseCase extends BaseNotificationUseCase {
  constructor(
    @Inject(NOTIFICATION_LOG_REPOSITORY) logRepo: INotificationLogRepository,
    @Inject(INBOX_REPOSITORY) inboxRepo: IInboxRepository,
    @Inject(NOTIFICATION_DISPATCHER) dispatcher: INotificationDispatcher,
    @Inject(NOTIFICATION_CUSTOMER_PORT) private readonly customerPort: INotificationCustomerPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) tx: ITenantAdmittedTransaction,
    @Inject(NOTIFICATION_TEMPLATE_REPOSITORY)
    private readonly templateRepo: INotificationTemplateRepository,
    @Inject(NOTIFICATION_PLATFORM_PORT) private readonly tenantPort: INotificationPlatformPort,
    @Inject(LOCALIZATION_PORT) private readonly localizationPort: ILocalizationPort,
  ) {
    super(logRepo, inboxRepo, dispatcher, tx);
  }

  async execute(
    input: SendServicePointsEarnedNotificationUseCaseInput,
  ): Promise<SendServicePointsEarnedNotificationUseCaseResult> {
    const templates = await this.templateRepo.findAllByTriggerEvent(input.tenantId, TRIGGER);
    if (templates.length === 0) {
      this.logger.warn('No template found — skipping', {
        tenantId: input.tenantId,
        triggerEvent: TRIGGER,
      });
      return { emailSent: false };
    }

    const customer = await this.customerPort.getCustomerInfo(input.customerId, input.tenantId);
    if (!customer) return { emailSent: false };

    const tenantInfo = await this.tenantPort.getTenantInfo(input.tenantId);
    const locale = tenantInfo?.locale ?? DEFAULT_LOCALE;
    this.localizeTemplates(templates, this.localizationPort, locale);

    const variables: TemplateVariables<typeof TRIGGER> = {
      customerName: escapeHtml(customer.name),
      totalPointsEarned: String(input.totalPointsEarned),
      currentBalance: String(input.currentBalance),
    };
    const emailSent = await this.dispatchTemplates(templates, input, customer.email, variables);
    return { emailSent };
  }
}
