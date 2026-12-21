import {
  BILLING_SUSPENSION_REASONS,
  type BillingSuspensionReason,
} from '@ikaro/types/protocol/billing-suspension';
import type { TenantAccessSuspensionReason } from '../../../shared/ports/tenant-access.port';
import type { SendSubscriptionSuspendedNotificationDto } from '../../notification/application/dtos/send-subscription-suspended-notification.dto';
import type { SuspensionReason } from './subscription.types';

// One list, many consumers: every member must be accepted by each consumer's own type. A consumer
// that kept its own copy would stop compiling here the day a member is added (UC-141 added one).
describe('BILLING_SUSPENSION_REASONS is the single list of suspension reasons', () => {
  it('is accepted, member by member, by the Billing aggregate, the tenant-access port and the Notification DTO', () => {
    const accepted = BILLING_SUSPENSION_REASONS.map((reason: BillingSuspensionReason) => {
      const aggregate: SuspensionReason = reason;
      const access: TenantAccessSuspensionReason = reason;
      const notification: SendSubscriptionSuspendedNotificationDto['reason'] = reason;
      return [aggregate, access, notification];
    });

    expect(accepted.map(([reason]) => reason)).toEqual([...BILLING_SUSPENSION_REASONS]);
    expect(BILLING_SUSPENSION_REASONS).toContain('SELF_DISCARD');
  });
});
