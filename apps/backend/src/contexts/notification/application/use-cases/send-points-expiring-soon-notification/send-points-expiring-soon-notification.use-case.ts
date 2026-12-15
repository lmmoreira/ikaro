import { Inject, Injectable } from '@nestjs/common';
import { escapeHtml } from '../../../../../shared/utils/escape-html';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../../shared/ports/tenant-admitted-transaction.port';
import { SendPointsExpiringSoonNotificationDto } from '../../dtos/send-points-expiring-soon-notification.dto';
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
import {
  DEFAULT_DATE_FORMAT,
  DEFAULT_LOCALE,
  DEFAULT_TIME_FORMAT,
} from '../../../domain/notification-locale.constants';
import { TemplateVariables } from '../../../domain/notification-template-key.mapping';
import { formatEmailInstant } from '../notification-email-format.helpers';
import { BaseNotificationUseCase } from '../base-notification.use-case';

const TRIGGER = NotificationTemplateKey.POINTS_EXPIRING_SOON;

export interface SendPointsExpiringSoonNotificationUseCaseInput {
  tenantId: SendPointsExpiringSoonNotificationDto['tenantId'];
  eventId: SendPointsExpiringSoonNotificationDto['eventId'];
  correlationId: SendPointsExpiringSoonNotificationDto['correlationId'];
  customerId: SendPointsExpiringSoonNotificationDto['customerId'];
  pointsExpiringSoon: SendPointsExpiringSoonNotificationDto['pointsExpiringSoon'];
  earliestExpiresAt: SendPointsExpiringSoonNotificationDto['earliestExpiresAt'];
}

export interface SendPointsExpiringSoonNotificationUseCaseResult {
  emailSent: boolean;
}

@Injectable()
export class SendPointsExpiringSoonNotificationUseCase extends BaseNotificationUseCase {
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
    input: SendPointsExpiringSoonNotificationUseCaseInput,
  ): Promise<SendPointsExpiringSoonNotificationUseCaseResult> {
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

    // The expiry is an instant; the customer reads it as the calendar day it falls on locally.
    const { date } = formatEmailInstant(input.earliestExpiresAt, tenantInfo?.timezone ?? 'UTC', {
      dateFormat: tenantInfo?.dateFormat ?? DEFAULT_DATE_FORMAT,
      timeFormat: tenantInfo?.timeFormat ?? DEFAULT_TIME_FORMAT,
    });
    const variables: TemplateVariables<typeof TRIGGER> = {
      customerName: escapeHtml(customer.name),
      pointsExpiringSoon: String(input.pointsExpiringSoon),
      earliestExpiresAt: date,
    };
    const emailSent = await this.dispatchTemplates(templates, input, customer.email, variables);
    return { emailSent };
  }
}
