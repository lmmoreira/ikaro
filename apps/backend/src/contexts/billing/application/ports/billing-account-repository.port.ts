import type { BillingAccount, BillingProvider } from '../../domain/billing-account.aggregate';

export const BILLING_ACCOUNT_REPOSITORY = Symbol('IBillingAccountRepository');

/** One billing account per tenant (`UNIQUE(tenant_id)`). */
export interface IBillingAccountRepository {
  /**
   * The tenant's account, with `countryCode` taken from the tenant's subscription row (an account
   * with no subscription is `BillingAccountSubscriptionMissingError`).
   */
  findByTenantId(tenantId: string): Promise<BillingAccount | null>;

  /**
   * B-I1 (`docs/LOCK_CATALOG.md`): the account row locked `FOR UPDATE`, hydrated like
   * `findByTenantId`. The identity save takes it so its whole-row `save()` cannot overwrite the
   * provider customer `assignProviderCustomer` stores in between, nor another save's fields. Throws
   * outside an active transaction. The country is read from the subscription row, which is
   * immutable, so no subscription lock is taken.
   */
  findByTenantIdForUpdate(tenantId: string): Promise<BillingAccount | null>;

  /**
   * Cross-tenant job lookup (no tenant: the webhook resolves the tenant from the provider customer
   * id before any tenant context exists), served by the UNIQUE standalone index
   * `UQ_billing_billing_accounts_provider_customer`.
   */
  findByProviderCustomerIdForJob(
    provider: BillingProvider,
    providerCustomerId: string,
  ): Promise<BillingAccount | null>;

  /**
   * The billing email of each tenant's account, for a whole page of tenants in one read (the price
   * announcement resolves a page of recipients without a query per tenant). Only tenants whose
   * account holds an email appear; the caller treats a missing key as "no billing email".
   */
  findBillingEmailsByTenantIds(tenantIds: readonly string[]): Promise<Map<string, string>>;

  /** Inserts or updates the account; never writes the country (it lives on the subscription). */
  save(account: BillingAccount): Promise<void>;

  /**
   * Stores the provider customer after `ensureCustomer`, **only** those two columns, in their own
   * statement: a whole-aggregate `save()` of an account read before the provider call could
   * overwrite an identity the manager saved in between (S16). Idempotent for the same customer;
   * a different customer already stored is never replaced. Resolves whether the tenant's account
   * now holds `providerCustomerId` (`false` for no account, or another customer already stored).
   */
  assignProviderCustomer(
    tenantId: string,
    provider: BillingProvider,
    providerCustomerId: string,
  ): Promise<boolean>;
}
