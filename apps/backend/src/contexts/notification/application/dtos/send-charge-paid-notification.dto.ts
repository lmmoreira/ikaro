import { BaseNotificationDto } from './base-notification.dto';

export interface SendChargePaidNotificationDto extends BaseNotificationDto {
  amountMinor: number;
  currency: string;
  paidAt: string;
  recipientEmail: string | null;
  exempt: boolean;
  /** The tenant's purge was requested when the payment was applied (M27-S03b): no receipt. */
  purging: boolean;
}
