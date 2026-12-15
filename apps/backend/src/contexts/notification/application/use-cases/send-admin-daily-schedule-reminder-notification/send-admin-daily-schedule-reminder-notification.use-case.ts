import { Inject, Injectable } from '@nestjs/common';
import { utcDateToLocalHHMM } from '../../../../../shared/utils/calendar-date';
import { escapeHtml } from '../../../../../shared/utils/escape-html';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../../shared/ports/tenant-admitted-transaction.port';
import { SendAdminDailyScheduleReminderNotificationDto } from '../../dtos/send-admin-daily-schedule-reminder-notification.dto';
import { BaseNotificationDto } from '../../dtos/base-notification.dto';
import {
  INotificationDispatcher,
  NOTIFICATION_DISPATCHER,
} from '../../ports/notification-dispatcher.port';
import {
  INotificationLogRepository,
  NOTIFICATION_LOG_REPOSITORY,
} from '../../ports/notification-log-repository.port';
import { ILocalizationPort, LOCALIZATION_PORT } from '../../ports/localization.port';
import { IInboxRepository, INBOX_REPOSITORY } from '../../../../../shared/ports/inbox.port';
import {
  INotificationStaffPort,
  NOTIFICATION_STAFF_PORT,
} from '../../ports/notification-staff.port';
import {
  INotificationPlatformPort,
  NOTIFICATION_PLATFORM_PORT,
} from '../../ports/notification-platform.port';
import {
  INotificationTemplateRepository,
  NOTIFICATION_TEMPLATE_REPOSITORY,
} from '../../ports/notification-template-repository.port';
import {
  DEFAULT_DATE_FORMAT,
  DEFAULT_LOCALE,
  DEFAULT_TIME_FORMAT,
} from '../../../domain/notification-locale.constants';
import { TemplateVariables } from '../../../domain/notification-template-key.mapping';
import {
  formatEmailDate,
  formatEmailTime,
  TenantEmailFormats,
} from '../notification-email-format.helpers';
import { BaseNotificationUseCase } from '../base-notification.use-case';

const TRIGGER = NotificationTemplateKey.ADMIN_DAILY_SCHEDULE_REMINDER;
const TABLE_KEY = 'adminDailySchedule';

export interface SendAdminDailyScheduleReminderNotificationUseCaseInput extends BaseNotificationDto {
  localDate: SendAdminDailyScheduleReminderNotificationDto['localDate'];
  bookingsToday: SendAdminDailyScheduleReminderNotificationDto['bookingsToday'];
  totalBookingsToday: SendAdminDailyScheduleReminderNotificationDto['totalBookingsToday'];
}

export interface SendAdminDailyScheduleReminderNotificationUseCaseResult {
  emailSent: boolean;
  recipientCount: number;
}

@Injectable()
export class SendAdminDailyScheduleReminderNotificationUseCase extends BaseNotificationUseCase {
  constructor(
    @Inject(NOTIFICATION_LOG_REPOSITORY) logRepo: INotificationLogRepository,
    @Inject(INBOX_REPOSITORY) inboxRepo: IInboxRepository,
    @Inject(NOTIFICATION_DISPATCHER) dispatcher: INotificationDispatcher,
    @Inject(NOTIFICATION_STAFF_PORT) private readonly staffPort: INotificationStaffPort,
    @Inject(NOTIFICATION_PLATFORM_PORT) private readonly tenantPort: INotificationPlatformPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) tx: ITenantAdmittedTransaction,
    @Inject(NOTIFICATION_TEMPLATE_REPOSITORY)
    private readonly templateRepo: INotificationTemplateRepository,
    @Inject(LOCALIZATION_PORT) private readonly localizationPort: ILocalizationPort,
  ) {
    super(logRepo, inboxRepo, dispatcher, tx);
  }

  async execute(
    input: SendAdminDailyScheduleReminderNotificationUseCaseInput,
  ): Promise<SendAdminDailyScheduleReminderNotificationUseCaseResult> {
    const templates = await this.templateRepo.findAllByTriggerEvent(input.tenantId, TRIGGER);
    if (templates.length === 0) {
      this.logger.warn('No template found — skipping', {
        tenantId: input.tenantId,
        triggerEvent: TRIGGER,
      });
      return { emailSent: false, recipientCount: 0 };
    }

    const managerEmails = await this.staffPort.getManagerEmails(input.tenantId);
    if (managerEmails.length === 0) {
      return { emailSent: false, recipientCount: 0 };
    }

    const tenantInfo = await this.tenantPort.getTenantInfo(input.tenantId);
    const timezone = tenantInfo?.timezone ?? 'UTC';
    const locale = tenantInfo?.locale ?? DEFAULT_LOCALE;
    const formats: TenantEmailFormats = {
      dateFormat: tenantInfo?.dateFormat ?? DEFAULT_DATE_FORMAT,
      timeFormat: tenantInfo?.timeFormat ?? DEFAULT_TIME_FORMAT,
    };
    this.localizeTemplates(templates, this.localizationPort, locale);
    const headers = this.localizationPort.getEmailTableHeaders(TABLE_KEY, locale);
    const variables: TemplateVariables<typeof TRIGGER> = {
      localDate: formatEmailDate(input.localDate, formats.dateFormat),
      bookingsSummary: this.buildBookingsHtml(input.bookingsToday, timezone, formats, headers),
    };

    const emailSent = await this.dispatchTemplatesToMany(
      templates,
      input,
      managerEmails,
      variables,
    );
    return { emailSent, recipientCount: emailSent ? managerEmails.length : 0 };
  }

  private buildBookingsHtml(
    bookingsToday: SendAdminDailyScheduleReminderNotificationUseCaseInput['bookingsToday'],
    timezone: string,
    formats: TenantEmailFormats,
    headers: Record<string, string>,
  ): string {
    if (bookingsToday.length === 0) {
      return `<p>${escapeHtml(headers.emptyState ?? 'No bookings for today')}</p>`;
    }

    const rows = bookingsToday
      .map((b) => {
        const startDate = new Date(b.appointmentSlot.startTime);
        const endDate = new Date(b.appointmentSlot.endTime);
        const localTime = formatEmailTime(
          utcDateToLocalHHMM(startDate, timezone),
          formats.timeFormat,
        );
        const durationMin = Math.round((endDate.getTime() - startDate.getTime()) / 60000);
        const serviceNames = b.lines.map((l) => escapeHtml(l.serviceName)).join(', ');
        const phone = b.customerPhone ? escapeHtml(b.customerPhone) : '-';
        const notes = b.adminNotes ? escapeHtml(b.adminNotes) : '-';
        return `<tr><td>${localTime}</td><td>${escapeHtml(b.customerName)}</td><td>${phone}</td><td>${serviceNames}</td><td>${durationMin} min</td><td>${notes}</td></tr>`;
      })
      .join('');

    const th = (key: string): string => escapeHtml(headers[key] ?? key);
    return `<table><thead><tr><th>${th('time')}</th><th>${th('customer')}</th><th>${th('phone')}</th><th>${th('services')}</th><th>${th('duration')}</th><th>${th('notes')}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
}
