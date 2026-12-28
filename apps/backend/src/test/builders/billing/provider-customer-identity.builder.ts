import type { TaxIdType } from '@ikaro/i18n';
import type {
  ProviderCustomerAddress,
  ProviderCustomerIdentity,
} from '../../../contexts/billing/application/ports/billing-provider.port';

/** The identity a billing account hands a provider: a Brazilian company with a CNPJ, no address, by default. */
export class ProviderCustomerIdentityBuilder {
  private accountId = 'account-1';
  private name = 'Lava Rápido';
  private email: string | null = 'billing@example.test';
  private taxId: string | null = '11222333000181';
  private taxIdType: TaxIdType | null = 'CNPJ';
  private countryCode = 'BR';
  private address: ProviderCustomerAddress | null = null;

  withAccountId(accountId: string): this {
    this.accountId = accountId;
    return this;
  }

  withName(name: string): this {
    this.name = name;
    return this;
  }

  withEmail(email: string | null): this {
    this.email = email;
    return this;
  }

  withTaxId(taxId: string, type: TaxIdType): this {
    this.taxId = taxId;
    this.taxIdType = type;
    return this;
  }

  withoutTaxId(): this {
    this.taxId = null;
    this.taxIdType = null;
    return this;
  }

  withCountryCode(countryCode: string): this {
    this.countryCode = countryCode;
    return this;
  }

  withAddress(address: ProviderCustomerAddress | null): this {
    this.address = address;
    return this;
  }

  /** A US company: an EIN, an email and a US address, the identity `USD_FAKE` bills. */
  asUnitedStates(): this {
    this.countryCode = 'US';
    this.taxId = '12-3456789';
    this.taxIdType = 'EIN';
    this.address = {
      street: 'Main Street',
      number: '100',
      city: 'Austin',
      state: 'TX',
      postalCode: '73301',
    };
    return this;
  }

  build(): ProviderCustomerIdentity {
    return {
      accountId: this.accountId,
      name: this.name,
      email: this.email,
      taxId: this.taxId,
      taxIdType: this.taxIdType,
      countryCode: this.countryCode,
      address: this.address,
    };
  }
}
