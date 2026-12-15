import { Inject, Injectable } from '@nestjs/common';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../../shared/ports/tenant-admitted-transaction.port';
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
  INotificationPlatformPort,
  NOTIFICATION_PLATFORM_PORT,
} from '../../ports/notification-platform.port';
import {
  INotificationTemplateRepository,
  NOTIFICATION_TEMPLATE_REPOSITORY,
} from '../../ports/notification-template-repository.port';
import { ILocalizationPort, LOCALIZATION_PORT } from '../../ports/localization.port';
import { BaseBookingReminderNotificationUseCase } from '../base-booking-reminder-notification.use-case';

export {
  BookingReminderNotificationUseCaseInput as SendBookingReminderDueTodayNotificationUseCaseInput,
  BookingReminderNotificationUseCaseResult as SendBookingReminderDueTodayNotificationUseCaseResult,
} from '../base-booking-reminder-notification.use-case';

@Injectable()
export class SendBookingReminderDueTodayNotificationUseCase extends BaseBookingReminderNotificationUseCase {
  protected readonly reminderTemplateKey = NotificationTemplateKey.BOOKING_REMINDER_DUE_TODAY;

  constructor(
    @Inject(NOTIFICATION_LOG_REPOSITORY) logRepo: INotificationLogRepository,
    @Inject(INBOX_REPOSITORY) inboxRepo: IInboxRepository,
    @Inject(NOTIFICATION_DISPATCHER) dispatcher: INotificationDispatcher,
    @Inject(NOTIFICATION_PLATFORM_PORT) tenantPort: INotificationPlatformPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) tx: ITenantAdmittedTransaction,
    @Inject(NOTIFICATION_TEMPLATE_REPOSITORY) templateRepo: INotificationTemplateRepository,
    @Inject(LOCALIZATION_PORT) localizationPort: ILocalizationPort,
  ) {
    super(logRepo, inboxRepo, dispatcher, tenantPort, tx, templateRepo, localizationPort);
  }
}
