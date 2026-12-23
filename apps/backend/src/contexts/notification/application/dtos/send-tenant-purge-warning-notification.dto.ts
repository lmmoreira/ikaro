import { BaseNotificationDto } from './base-notification.dto';

export interface SendTenantPurgeWarningNotificationDto extends BaseNotificationDto {
  /** ISO-8601 UTC: the effective purge date the e-mail names. */
  purgeAt: string;
  /** Always 7: the one warning the clean-up sends. */
  daysBefore: number;
  recipientEmail: string | null;
}
