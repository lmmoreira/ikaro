import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { IInboxRepository, INBOX_REPOSITORY } from '../../../../shared/ports/inbox.port';
import { IResourceRepository, RESOURCE_REPOSITORY } from '../ports/resource-repository.port';
import { ITenantLockPort, TENANT_LOCK_PORT } from '../ports/tenant-lock.port';
import { RaiseFutureCommitmentExceptionsForResourceService } from '../services/raise-future-commitment-exceptions-for-resource.service';

export interface CascadeStaffDeactivationUseCaseInput {
  tenantId: string;
  staffId: string;
  eventId: string;
  correlationId: string;
}

export interface CascadeStaffDeactivationUseCaseResult {
  cascaded: boolean;
}

/**
 * UC-048: the Booking context's own reaction to `StaffDeactivated`, applying UC-047's exact
 * effect (deactivate) to whichever `Resource` wraps the deactivated staff member, if any.
 * No-ops when no such Resource exists (A1) — nothing to cascade.
 */
@Injectable()
export class CascadeStaffDeactivationUseCase {
  static readonly CONSUMER_NAME = 'cascade-staff-deactivation';

  constructor(
    @Inject(RESOURCE_REPOSITORY) private readonly resourceRepo: IResourceRepository,
    @Inject(INBOX_REPOSITORY) private readonly inboxRepo: IInboxRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    @Inject(TENANT_LOCK_PORT) private readonly tenantLock: ITenantLockPort,
    private readonly raiseExceptions: RaiseFutureCommitmentExceptionsForResourceService,
  ) {}

  async execute(
    input: CascadeStaffDeactivationUseCaseInput,
  ): Promise<CascadeStaffDeactivationUseCaseResult> {
    // A separate, already-correct concern, unrelated to the staff-wrap race below — an early
    // return before the transaction opens is fine here.
    if (await this.isAlreadyProcessed(input.eventId)) return { cascaded: false };

    return this.tx.run(input.tenantId, async () => {
      // Serializes against CreateResourceUseCase/UpdateResourceUseCase's own lockTenantStaff
      // acquisition for the same (tenantId, staffId): whichever side wins the lock fully
      // determines what the other sees once it proceeds (M21-S06). The lookup below must happen
      // after acquiring the lock — not just before save() — so a concurrent create/update that's
      // still mid-flight when this cascade wins the lock is correctly seen once it commits and
      // releases, and vice versa.
      await this.tenantLock.lockTenantStaff(input.tenantId, input.staffId);

      const resource = await this.resourceRepo.findByRefId(input.staffId, input.tenantId);
      if (!resource) {
        await this.inboxRepo.markProcessed(
          input.eventId,
          CascadeStaffDeactivationUseCase.CONSUMER_NAME,
        );
        return { cascaded: false };
      }

      resource.deactivate();
      await this.resourceRepo.save(resource);
      // UC-048 → UC-073: the cascade deactivates the resource itself (it never goes through
      // DeactivateResourceUseCase), so it raises the worklist entries too. A redelivered event
      // never gets here twice — the inbox row below commits in the same transaction.
      await this.raiseExceptions.raiseForResource({
        tenantId: input.tenantId,
        resourceId: resource.id,
        correlationId: input.correlationId,
      });
      await this.inboxRepo.markProcessed(
        input.eventId,
        CascadeStaffDeactivationUseCase.CONSUMER_NAME,
      );

      return { cascaded: true };
    });
  }

  private isAlreadyProcessed(eventId: string): Promise<boolean> {
    return this.inboxRepo.hasBeenProcessed(eventId, CascadeStaffDeactivationUseCase.CONSUMER_NAME);
  }
}
