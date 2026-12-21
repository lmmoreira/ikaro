import type { BillingSuspensionReason } from '@ikaro/types/protocol/billing-suspension';
import { BaseNotificationDto } from './base-notification.dto';

export interface SendSubscriptionSuspendedNotificationDto extends BaseNotificationDto {
  reason: BillingSuspensionReason;
  purgeAt: string;
  recipientEmail: string | null;
}
