import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { TenantNotFoundError } from '../../domain/errors/platform-domain.error';
import { ITenantRepository, TENANT_REPOSITORY } from '../ports/tenant-repository.port';

export interface RenameTenantUseCaseInput {
  tenantId: string;
  name: string;
}

export interface RenameTenantUseCaseResult {
  tenantId: string;
  name: string;
}

@Injectable()
export class RenameTenantUseCase {
  constructor(
    @Inject(TENANT_REPOSITORY) private readonly tenantRepo: ITenantRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(input: RenameTenantUseCaseInput): Promise<RenameTenantUseCaseResult> {
    const { tenantId, name } = input;
    const tenant = await this.tenantRepo.findById(tenantId);
    if (!tenant) throw new TenantNotFoundError(tenantId);

    tenant.updateName(name);

    await this.tx.run(tenantId, async () => {
      await this.tenantRepo.save(tenant);
    });

    return { tenantId: tenant.id, name: tenant.name };
  }
}
