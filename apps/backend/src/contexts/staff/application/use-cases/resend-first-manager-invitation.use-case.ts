import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import {
  DOMAIN_EVENT_PUBLISHER,
  IDomainEventPublisher,
} from '../../../../shared/ports/domain-event-publisher.port';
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
 * It writes no row: the aggregate changes nothing, so the event leaves through the shared
 * `IDomainEventPublisher` and not `save()`. A `save()` would rewrite the whole row from this read,
 * and a manager signing in between the read and the write would have `google_oauth_id` and `name`
 * written back to null. Without a write there is nothing to overwrite and no lock to take; the worst
 * a race with the first login can do is one extra email to a manager who has just signed in.
 */
@Injectable()
export class ResendFirstManagerInvitationUseCase {
  constructor(
    @Inject(STAFF_REPOSITORY) private readonly staffRepo: IStaffRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    @Inject(DOMAIN_EVENT_PUBLISHER) private readonly eventPublisher: IDomainEventPublisher,
  ) {}

  async execute(
    input: ResendFirstManagerInvitationUseCaseInput,
  ): Promise<ResendFirstManagerInvitationUseCaseResult> {
    const { tenantId, correlationId } = input;
    const email = Email.create(input.email).address;

    return this.tx.run(tenantId, async () => {
      const staff = await this.staffRepo.findByTenantAndEmail(tenantId, email);
      // Nothing but a pending first manager is a "first manager": a row that is not a MANAGER or
      // is deactivated is treated as absent, so the page keeps waiting and nothing is mailed.
      if (staff?.role !== 'MANAGER' || !staff.isActive) return { sent: false, ready: false };
      if (staff.googleOAuthId) return { sent: false, ready: true };

      staff.resendInvitation(correlationId);
      await this.eventPublisher.publishPending(staff);
      return { sent: true, ready: true };
    });
  }
}
