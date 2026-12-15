import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import {
  ResourceScopedScheduleRemovalForbiddenError,
  ScheduleClosureNotFoundError,
} from '../../domain/errors/booking-domain.error';
import {
  IScheduleClosureRepository,
  SCHEDULE_CLOSURE_REPOSITORY,
} from '../ports/schedule-closure-repository.port';

export type RemoveClosureUseCaseInput = {
  id: string;
  tenantId: string;
  actorRole: 'STAFF' | 'MANAGER';
};

@Injectable()
export class RemoveClosureUseCase {
  constructor(
    @Inject(SCHEDULE_CLOSURE_REPOSITORY)
    private readonly closureRepo: IScheduleClosureRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(input: RemoveClosureUseCaseInput): Promise<void> {
    const { id, tenantId, actorRole } = input;
    const closure = await this.closureRepo.findById(id, tenantId);
    if (!closure) throw new ScheduleClosureNotFoundError(id);
    // Same rule as creating one: a resource-scoped closure is a MANAGER-only write (UC-010e).
    // Checked after the load so a missing id stays a 404 for every role.
    if (closure.resourceId !== null && actorRole !== 'MANAGER') {
      throw new ResourceScopedScheduleRemovalForbiddenError();
    }

    await this.tx.run(input.tenantId, async () => {
      await this.closureRepo.delete(input.id, tenantId);
    });
  }
}
