import { Inject, Injectable } from '@nestjs/common';
import {
  APPLICATION_CONFIG,
  IApplicationConfig,
} from '../../../../../shared/ports/application-config.port';
import { escapeHtml } from '../../../../../shared/utils/escape-html';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../../shared/ports/tenant-admitted-transaction.port';
import { SendBookingInfoSubmittedNotificationDto } from '../../dtos/send-booking-info-submitted-notification.dto';
import { BaseNotificationDto } from '../../dtos/base-notification.dto';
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
  INotificationStaffPort,
  NOTIFICATION_STAFF_PORT,
} from '../../ports/notification-staff.port';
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

const TRIGGER = NotificationTemplateKey.BOOKING_INFO_SUBMITTED_ADMIN;

export interface SendBookingInfoSubmittedNotificationUseCaseInput extends BaseNotificationDto {
  bookingId: SendBookingInfoSubmittedNotificationDto['bookingId'];
  submittedByEmail: SendBookingInfoSubmittedNotificationDto['submittedByEmail'];
  infoPayload: SendBookingInfoSubmittedNotificationDto['infoPayload'];
}

export interface SendBookingInfoSubmittedNotificationUseCaseResult {
  emailSent: boolean;
}

@Injectable()
export class SendBookingInfoSubmittedNotificationUseCase extends BaseNotificationUseCase {
  constructor(
    @Inject(NOTIFICATION_LOG_REPOSITORY) logRepo: INotificationLogRepository,
    @Inject(INBOX_REPOSITORY) inboxRepo: IInboxRepository,
    @Inject(NOTIFICATION_DISPATCHER) dispatcher: INotificationDispatcher,
    @Inject(NOTIFICATION_STAFF_PORT) private readonly staffPort: INotificationStaffPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) tx: ITenantAdmittedTransaction,
    @Inject(NOTIFICATION_TEMPLATE_REPOSITORY)
    private readonly templateRepo: INotificationTemplateRepository,
    @Inject(NOTIFICATION_PLATFORM_PORT) private readonly tenantPort: INotificationPlatformPort,
    @Inject(LOCALIZATION_PORT) private readonly localizationPort: ILocalizationPort,
    @Inject(APPLICATION_CONFIG) private readonly config: IApplicationConfig,
  ) {
    super(logRepo, inboxRepo, dispatcher, tx);
  }

  async execute(
    input: SendBookingInfoSubmittedNotificationUseCaseInput,
  ): Promise<SendBookingInfoSubmittedNotificationUseCaseResult> {
    const templates = await this.templateRepo.findAllByTriggerEvent(input.tenantId, TRIGGER);
    if (templates.length === 0) {
      this.logger.warn('No template found — skipping', {
        tenantId: input.tenantId,
        triggerEvent: TRIGGER,
      });
      return { emailSent: false };
    }

    const managerEmails = await this.staffPort.getManagerEmails(input.tenantId);
    if (managerEmails.length === 0) return { emailSent: false };

    const tenantInfo = await this.tenantPort.getTenantInfo(input.tenantId);
    const locale = tenantInfo?.locale ?? DEFAULT_LOCALE;
    this.localizeTemplates(templates, this.localizationPort, locale);

    const frontendUrl = this.config.getOrThrow('FRONTEND_URL');
    const bookingLink = `${frontendUrl}/dashboard/bookings/${input.bookingId}`;
    const customerResponse =
      typeof input.infoPayload['notes'] === 'string' ? input.infoPayload['notes'] : '';

    const variables: TemplateVariables<typeof TRIGGER> = {
      submittedByEmail: escapeHtml(input.submittedByEmail),
      customerResponse: escapeHtml(customerResponse),
      bookingLink,
    };
    const emailSent = await this.dispatchTemplatesToMany(
      templates,
      input,
      managerEmails,
      variables,
    );
    return { emailSent };
  }
}
