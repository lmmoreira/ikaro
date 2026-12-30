import { Injectable } from '@nestjs/common';
import { buildBookingDeepLinkUrl } from '@ikaro/types/protocol/links';
import { utcDateToLocalDate } from '../../../../shared/utils/calendar-date';
import { escapeHtml } from '../../../../shared/utils/escape-html';
import { NotificationTemplateKey } from '../../domain/notification-template-key.enum';
import { TemplateVariables } from '../../domain/notification-template-key.mapping';
import {
  BaseRecurringScheduleCustomerNotificationUseCase,
  RecurringScheduleCustomerNotificationUseCaseResult,
} from '../use-cases/base-recurring-schedule-customer-notification.use-case';
import { formatEmailDateTime } from '../use-cases/notification-email-format.helpers';
import {
  customerVariables,
  RecurringScheduleNotificationContext,
  RecurringScheduleNotificationInput,
} from '../use-cases/recurring-schedule-notification.helpers';

export interface SendAvailabilityAlertMatchedEmailInput extends RecurringScheduleNotificationInput {
  // ISO-8601 UTC instant the matching window opens (the event's matchingWindowStart).
  matchingWindowStart: string;
  // The alert's preferred resource and duration; absent on an event published before the event
  // carried `durationMinutes`.
  resourceId?: string | null;
  durationMinutes?: number | null;
}

export type SendAvailabilityAlertMatchedEmailResult =
  RecurringScheduleCustomerNotificationUseCaseResult;

// UC-072 (M23-S38): the email half of the availability-alert notification — tells the customer a
// slot opened inside their alert's window. Reporting how the send went is the job of
// SendAvailabilityAlertMatchedNotificationUseCase, which wraps this one.
@Injectable()
export class SendAvailabilityAlertMatchedEmailService extends BaseRecurringScheduleCustomerNotificationUseCase<SendAvailabilityAlertMatchedEmailInput> {
  protected templateKeyFor(): NotificationTemplateKey {
    return NotificationTemplateKey.AVAILABILITY_ALERT_MATCHED_CUSTOMER;
  }

  protected variablesFor(
    input: SendAvailabilityAlertMatchedEmailInput,
    context: RecurringScheduleNotificationContext,
  ): TemplateVariables<NotificationTemplateKey.AVAILABILITY_ALERT_MATCHED_CUSTOMER> {
    return {
      ...customerVariables(context),
      matchingWindow: formatEmailDateTime(input.matchingWindowStart, context.timezone, context),
      bookingUrl: escapeHtml(
        buildBookingDeepLinkUrl(context.hotsiteUrl, {
          serviceId: input.serviceId,
          date: utcDateToLocalDate(new Date(input.matchingWindowStart), context.timezone),
          durationMinutes: input.durationMinutes,
          resourceId: input.resourceId,
        }),
      ),
    };
  }

  // The email has already gone out when the audit-log row is written, and the inbox claim is kept
  // so a redelivery cannot send it twice. A lost row must therefore not fail the use case:
  // the caller would report a delivered email as FAILED, and nothing would ever correct it.
  protected override async saveLog(
    tenantId: string,
    eventId: string,
    notificationType: string,
    channel: string,
    recipientEmail: string,
    consumerName: string,
  ): Promise<void> {
    try {
      await super.saveLog(
        tenantId,
        eventId,
        notificationType,
        channel,
        recipientEmail,
        consumerName,
      );
    } catch (err) {
      this.logger.error(
        'Could not write the notification log of an email that was sent',
        err instanceof Error ? err.stack : String(err),
        { tenantId, notificationType },
      );
    }
  }
}
