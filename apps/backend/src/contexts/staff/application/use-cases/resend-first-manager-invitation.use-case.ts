import { Inject, Injectable } from '@nestjs/common';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { Email } from '../../../../shared/value-objects/email.vo';
import { IStaffRepository, STAFF_REPOSITORY } from '../ports/staff-repository.port';

export interface ResendFirstManagerInvitationUseCaseInput {
  tenantId: string;
  email: string;
  correlationId: string;
}

// `sent`: the invitation event was re-raised (it does not prove an email left the system:
// Notification acks without sending when the tenant has no STAFF_INVITATION template yet).
// `ready`: the first-manager row exists, so one-click Google sign-in can work.
export interface ResendFirstManagerInvitationUseCaseResult {
  sent: boolean;
  ready: boolean;
}

/**
 * UC-127 A10: re-raises `StaffInvited` for the first manager of a just-signed-up tenant who has not
 * signed in yet, so the existing Notification path sends the invitation / login email again.
 *
 * The whole read-then-save runs under a row lock (`findByTenantAndEmailForUpdate`): `save()`
 * rewrites the whole row, so a resend that read the row before the manager's first Google login
 * committed would write `google_oauth_id` and `name` back to null. Under the lock a concurrent link
 * either commits first (the resend then sees it) or waits for the resend (docs/LOCK_CATALOG.md R7).
 */
@Injectable()
export class ResendFirstManagerInvitationUseCase {
  constructor(
    @Inject(STAFF_REPOSITORY) private readonly staffRepo: IStaffRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
  ) {}

  async execute(
    input: ResendFirstManagerInvitationUseCaseInput,
  ): Promise<ResendFirstManagerInvitationUseCaseResult> {
    const { tenantId, correlationId } = input;
    const email = Email.create(input.email).address;

    return this.txManager.run(async () => {
      const staff = await this.staffRepo.findByTenantAndEmailForUpdate(tenantId, email);
      // Nothing but a pending first manager is a "first manager": a row that is not a MANAGER or
      // is deactivated is treated as absent, so the page keeps waiting and nothing is mailed.
      if (staff?.role !== 'MANAGER' || !staff.isActive) return { sent: false, ready: false };
      if (staff.googleOAuthId) return { sent: false, ready: true };

      staff.resendInvitation(correlationId);
      await this.staffRepo.save(staff);
      return { sent: true, ready: true };
    });
  }
}
