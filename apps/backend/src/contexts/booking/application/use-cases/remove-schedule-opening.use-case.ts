import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import {
  ResourceScopedScheduleRemovalForbiddenError,
  ScheduleOpeningNotFoundError,
  TenantOpeningHasResourceDependentsError,
} from '../../domain/errors/booking-domain.error';
import {
  IScheduleOpeningRepository,
  SCHEDULE_OPENING_REPOSITORY,
} from '../ports/schedule-opening-repository.port';
import { ITenantLockPort, TENANT_LOCK_PORT } from '../ports/tenant-lock.port';

export type RemoveScheduleOpeningUseCaseInput = {
  id: string;
  tenantId: string;
  actorRole: 'STAFF' | 'MANAGER';
};

@Injectable()
export class RemoveScheduleOpeningUseCase {
  constructor(
    @Inject(SCHEDULE_OPENING_REPOSITORY)
    private readonly openingRepo: IScheduleOpeningRepository,
    @Inject(TENANT_LOCK_PORT)
    private readonly tenantLock: ITenantLockPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(input: RemoveScheduleOpeningUseCaseInput): Promise<void> {
    const { id, tenantId, actorRole } = input;
    const opening = await this.openingRepo.findById(id, tenantId);
    if (!opening) throw new ScheduleOpeningNotFoundError(id);
    // Same rule as creating one: a resource-scoped opening is a MANAGER-only write (UC-010f).
    // Checked after the load (a missing id stays a 404 for every role) and before the transaction
    // and lock, which only a tenant-wide opening ever takes.
    if (opening.resourceId !== null && actorRole !== 'MANAGER') {
      throw new ResourceScopedScheduleRemovalForbiddenError();
    }

    await this.tx.run(input.tenantId, async () => {
      // A resource-scoped opening on a date the tenant is normally closed can only exist
      // because this tenant-wide opening let it be created in the first place (see
      // OpenScheduleUseCase's tenant-window prerequisite) — removing it first would leave those
      // resource openings outside any window the tenant has open (docs/DATABASE_SCHEMA.md §
      // schedule_openings Rules). Block the removal instead; the resource-scoped openings must
      // be removed first. The lock is the same (tenantId, date) key OpenScheduleUseCase takes
      // before its own dependent-check, so a concurrent create can't slip a new dependent in
      // between this check and the delete below.
      if (opening.resourceId === null) {
        await this.tenantLock.lockTenantDay(tenantId, opening.date.value);
        const hasDependents = await this.openingRepo.existsResourceScopedForDate(
          tenantId,
          opening.date.value,
        );
        if (hasDependents) {
          throw new TenantOpeningHasResourceDependentsError(opening.date.value);
        }
      }
      await this.openingRepo.delete(input.id, tenantId);
    });
  }
}
