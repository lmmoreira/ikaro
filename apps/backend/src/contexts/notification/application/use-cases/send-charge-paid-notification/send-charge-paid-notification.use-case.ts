import { Injectable } from '@nestjs/common';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import { SendChargePaidNotificationDto } from '../../dtos/send-charge-paid-notification.dto';
import {
  BaseBillingNotificationUseCase,
  BillingEmailResult,
} from '../base-billing-notification.use-case';

export interface SendChargePaidNotificationUseCaseInput {
  tenantId: SendChargePaidNotificationDto['tenantId'];
  eventId: SendChargePaidNotificationDto['eventId'];
  correlationId: SendChargePaidNotificationDto['correlationId'];
  amountMinor: SendChargePaidNotificationDto['amountMinor'];
  currency: SendChargePaidNotificationDto['currency'];
  paidAt: SendChargePaidNotificationDto['paidAt'];
  recipientEmail: SendChargePaidNotificationDto['recipientEmail'];
  exempt: SendChargePaidNotificationDto['exempt'];
  purging: SendChargePaidNotificationDto['purging'];
}
export type SendChargePaidNotificationUseCaseResult = BillingEmailResult;

// The receipt email (UC-124): the tenant-local day the payment was confirmed. An exempt tenant is
// never emailed about billing: a payment that lands on one (the race with the operator's exemption)
// carries a null recipientEmail, which alone would fall back to the managers.
@Injectable()
export class SendChargePaidNotificationUseCase extends BaseBillingNotificationUseCase {
  async execute(
    input: SendChargePaidNotificationUseCaseInput,
  ): Promise<SendChargePaidNotificationUseCaseResult> {
    // A tenant being purged is sent nothing either (M27-S03b): the payment is recorded, the money is
    // returned by hand, and no log row is written for a tenant whose data is being erased.
    if (input.exempt || input.purging) return { emailSent: false };
    const emailSent = await this.sendBillingEmail({
      key: NotificationTemplateKey.CHARGE_PAID,
      dto: input,
      recipientEmail: input.recipientEmail,
      buildVariables: (ctx) => ({
        tenantName: ctx.tenantName,
        amount: ctx.money(input.amountMinor, input.currency),
        paidDate: ctx.instantDate(input.paidAt),
      }),
    });
    return { emailSent };
  }
}
