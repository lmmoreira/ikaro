import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { ResourceNotFoundError } from '../../domain/errors/resource.error';
import { IResourceRepository, RESOURCE_REPOSITORY } from '../ports/resource-repository.port';
import { RaiseFutureCommitmentExceptionsForResourceService } from '../services/raise-future-commitment-exceptions-for-resource.service';

export interface DeactivateResourceUseCaseInput {
  id: string;
  tenantId: string;
  correlationId: string;
}

@Injectable()
export class DeactivateResourceUseCase {
  constructor(
    @Inject(RESOURCE_REPOSITORY) private readonly resourceRepo: IResourceRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    private readonly raiseExceptions: RaiseFutureCommitmentExceptionsForResourceService,
  ) {}

  async execute(input: DeactivateResourceUseCaseInput): Promise<void> {
    const resource = await this.resourceRepo.findById(input.id, input.tenantId);
    if (!resource) throw new ResourceNotFoundError(input.id);

    resource.deactivate();

    await this.tx.run(input.tenantId, async () => {
      await this.resourceRepo.save(resource);
      // UC-047/UC-073: every future booking on the resource becomes a worklist entry — same
      // transaction, so the deactivation and its impact record commit (or roll back) together.
      await this.raiseExceptions.raiseForResource({
        tenantId: input.tenantId,
        resourceId: input.id,
        correlationId: input.correlationId,
      });
    });
  }
}
