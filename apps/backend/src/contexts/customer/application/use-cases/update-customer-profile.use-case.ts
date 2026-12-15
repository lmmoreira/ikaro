import { Inject, Injectable } from '@nestjs/common';
import {
  Address,
  AddressProps,
  AddressValidationError,
} from '../../../../shared/value-objects/address';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import {
  CustomerAddressValidationError,
  CustomerNotFoundError,
} from '../../domain/errors/customer-domain.error';
import { CUSTOMER_REPOSITORY, ICustomerRepository } from '../ports/customer-repository.port';
import { UpdateCustomerProfileDto } from '../dtos/update-customer-profile.dto';

export type UpdateCustomerProfileUseCaseInput = UpdateCustomerProfileDto & {
  tenantId: string;
  customerId: string;
  countryCode: string;
};

export type UpdateCustomerProfileUseCaseResult = {
  customerId: string;
  email: string;
  name: string;
  phone: string | null;
  defaultAddress: AddressProps | null;
};

@Injectable()
export class UpdateCustomerProfileUseCase {
  constructor(
    @Inject(CUSTOMER_REPOSITORY) private readonly customerRepo: ICustomerRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(
    dto: UpdateCustomerProfileUseCaseInput,
  ): Promise<UpdateCustomerProfileUseCaseResult> {
    const customer = await this.customerRepo.findById(dto.customerId, dto.tenantId);
    if (!customer) throw new CustomerNotFoundError(dto.customerId);

    const name = dto.name ?? customer.name;
    const phone = dto.phone === undefined ? (customer.phone?.value ?? null) : dto.phone;

    let defaultAddress: Address | null;
    if (dto.defaultAddress === undefined) {
      defaultAddress = customer.defaultAddress;
    } else if (dto.defaultAddress === null) {
      defaultAddress = null;
    } else {
      try {
        defaultAddress = Address.create(
          { ...dto.defaultAddress, complement: dto.defaultAddress.complement ?? undefined },
          CountryCode.create(dto.countryCode).spec.address,
        );
      } catch (err) {
        if (err instanceof AddressValidationError) {
          throw new CustomerAddressValidationError(err.message, err.code, err.params);
        }
        throw err;
      }
    }

    customer.updateProfile(name, phone, defaultAddress);

    await this.tx.run(dto.tenantId, () => this.customerRepo.save(customer));

    return {
      customerId: customer.id,
      email: customer.email.address,
      name: customer.name,
      phone: customer.phone?.value ?? null,
      defaultAddress: customer.defaultAddress?.toJSON() ?? null,
    };
  }
}
