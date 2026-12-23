import { Inject, Injectable } from '@nestjs/common';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import {
  TENANT_ACCESS_PORT,
  type TenantAccessPort,
} from '../../../../shared/ports/tenant-access.port';
import { Customer } from '../../domain/customer.aggregate';
import { CustomerTenantPurgingError } from '../../domain/errors/customer-domain.error';
import { CUSTOMER_REPOSITORY, ICustomerRepository } from '../ports/customer-repository.port';

export interface FindOrCreateCustomerUseCaseInput {
  tenantId: string;
  googleOAuthId: string;
  email: string;
  name: string;
}

export interface FindOrCreateCustomerUseCaseResult {
  customerId: string;
  created: boolean;
}

@Injectable()
export class FindOrCreateCustomerUseCase {
  constructor(
    @Inject(CUSTOMER_REPOSITORY) private readonly customerRepo: ICustomerRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(TENANT_ACCESS_PORT) private readonly tenantAccess: TenantAccessPort,
  ) {}

  async execute(
    input: FindOrCreateCustomerUseCaseInput,
  ): Promise<FindOrCreateCustomerUseCaseResult> {
    const existing = await this.customerRepo.findByTenantAndOAuthId(
      input.tenantId,
      input.googleOAuthId,
    );
    if (existing) return { customerId: existing.id, created: false };

    // The route is pre-auth and sends no tenant header, so the access guard never decides it: a
    // row written after the tenant purge's CUSTOMER step finished would outlive its erasure.
    // Read before the transaction opens (no cross-service call inside txManager.run()).
    const access = await this.tenantAccess.getAccess(input.tenantId);
    if (access.purging === true) throw new CustomerTenantPurgingError(input.tenantId);

    const customer = Customer.create(input.tenantId, input.googleOAuthId, input.email, input.name);
    await this.txManager.run(async () => {
      await this.customerRepo.save(customer);
    });
    return { customerId: customer.id, created: true };
  }
}
