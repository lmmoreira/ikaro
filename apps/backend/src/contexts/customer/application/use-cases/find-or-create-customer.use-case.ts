import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { Customer } from '../../domain/customer.aggregate';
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
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(
    input: FindOrCreateCustomerUseCaseInput,
  ): Promise<FindOrCreateCustomerUseCaseResult> {
    const existing = await this.customerRepo.findByTenantAndOAuthId(
      input.tenantId,
      input.googleOAuthId,
    );
    if (existing) return { customerId: existing.id, created: false };

    const customer = Customer.create(input.tenantId, input.googleOAuthId, input.email, input.name);
    await this.tx.run(input.tenantId, async () => {
      await this.customerRepo.save(customer);
    });
    return { customerId: customer.id, created: true };
  }
}
