import type {
  AutoBillingMode,
  NormalizedChargeStatus,
  NormalizedProviderEvent,
  ProviderAccountHealth,
} from '../../domain/provider-events';

export const BILLING_PROVIDER_REGISTRY = Symbol('BillingProviderRegistry');

export interface ProviderCustomerIdentity {
  readonly name: string;
  /** `null` when the account holds no billing email: the provider's own notifications are off, so none is needed. */
  readonly email: string | null;
  /** Asaas enforces the CPF/CNPJ when a charge is created, so it is sent at customer creation. */
  readonly taxId: string | null;
  readonly countryCode: string;
  /**
   * The payer's full address: the provider's automatic NFS-e needs it (docs/ASAAS_PROVIDER.md
   * A15). `null` until the billing identity is complete; a charge is never created before that.
   */
  readonly address: ProviderCustomerAddress | null;
}

/** The billing identity's address in the port's own terms: no provider type and no shared VO crosses the seam. */
export interface ProviderCustomerAddress {
  readonly street: string;
  readonly number: string;
  readonly complement?: string;
  readonly neighborhood?: string;
  readonly city: string;
  readonly state: string;
  /** The postal code (CEP in Brazil), as stored. */
  readonly postalCode: string;
}

export interface ProviderChargeLine {
  readonly description: string;
  readonly amountMinor: number;
}

export interface ProviderCustomerLocation {
  readonly countryCode: string;
  readonly postalCode?: string;
  readonly state?: string;
}

export interface CreateProviderChargeInput {
  readonly merchantProfileKey: string;
  readonly providerCustomerId: string;
  /** `YYYY-MM-DD`, a calendar day. */
  readonly dueDate: string;
  readonly lines: readonly ProviderChargeLine[];
  readonly currency: string;
  readonly taxBehavior: 'INCLUSIVE' | 'EXCLUSIVE';
  readonly customerLocation: ProviderCustomerLocation;
  readonly description: string;
  /**
   * Our charge id: at most 100 characters (Asaas), echoed back in the provider's webhooks. It is
   * also the retry key: `createCharge` called again with the same value returns the charge it
   * already created. Asaas does not enforce that on `externalReference` itself, so its adapter
   * sends the same value as the `Idempotency-Key` header and, on the 409, looks the charge up.
   */
  readonly externalReference: string;
  /** The web billing page the hosted payment page returns to. */
  readonly returnUrl: string;
}

export interface ProviderPaymentLink {
  readonly paymentUrl: string;
  /**
   * `null` when the provider documents no expiry for the link (Asaas does not: its `invoiceUrl`
   * keeps loading after the charge is paid or cancelled, docs/ASAAS_PROVIDER.md § 2.2), so
   * the caller keeps the link and re-fetches it on demand instead of inventing an expiry.
   */
  readonly expiresAt: Date | null;
}

export interface ProviderTaxBreakdown {
  readonly totalTaxMinor: number;
  readonly lines: readonly ProviderChargeLine[];
  readonly providerCalculationId?: string;
}

export interface CreatedProviderCharge extends ProviderPaymentLink {
  readonly providerChargeId: string;
  readonly totalMinor: number;
  /** Empty while every price is tax-inclusive (BR); the Stripe adapter fills it. */
  readonly tax: ProviderTaxBreakdown;
}

export type WebhookHeaders = Readonly<Record<string, string | undefined>>;

/**
 * The single seam to payment providers, in Ikaro's terms; no provider type leaks past an adapter.
 * Every method that crosses the network is registered in `externalSideEffectPorts`, so none may be
 * called inside `txManager.run()`. `parseWebhook` is local and is not registered.
 */
export interface BillingProviderPort {
  /**
   * Creates the provider customer, or updates the one this tenant already has. `knownProviderCustomerId`
   * is the id the billing account already stores (`null` for the first call): with it the adapter
   * updates that customer by id and never looks one up, so two charges of one tenant issued at the
   * same moment cannot each create a customer (the provider enforces no unique reference). Without
   * it the adapter looks the customer up by `tenantId` first and creates only when none exists.
   */
  ensureCustomer(
    tenantId: string,
    identity: ProviderCustomerIdentity,
    knownProviderCustomerId: string | null,
  ): Promise<{ providerCustomerId: string }>;
  createCharge(input: CreateProviderChargeInput): Promise<CreatedProviderCharge>;
  regeneratePaymentLink(providerChargeId: string): Promise<ProviderPaymentLink>;
  /** Throws `ChargeAlreadyPaidError` when the provider refuses because the charge was just paid. */
  cancelCharge(providerChargeId: string): Promise<void>;
  startAutoBilling(
    providerCustomerId: string,
    mode: AutoBillingMode,
  ): Promise<{ authorizationUrl: string }>;
  revokeAutoBilling(providerCustomerId: string): Promise<void>;
  fetchChargeStatus(providerChargeId: string): Promise<NormalizedChargeStatus>;
  /**
   * Every provider charge whose `externalReference` is exactly `externalReference` (our charge id),
   * each with its current status; empty when the provider holds none. It finds the invoice of a
   * charge whose creation call may have reached the provider but whose answer was never stored (TD64).
   * The reference is a label, not a key, so more than one match is possible and the caller decides
   * what to do with each. A provider failure throws `ProviderRequestError`.
   */
  findChargeByReference(externalReference: string): Promise<readonly NormalizedChargeStatus[]>;
  readAccountHealth(merchantProfileKey: string): Promise<ProviderAccountHealth>;
  reenableWebhookQueue(merchantProfileKey: string): Promise<void>;
  /**
   * Normalises an inbound webhook body: local, no network, stateless. It does not authenticate the
   * request (the Asaas token check is the BFF's; a Stripe adapter verifies its signature here).
   * Throws `InvalidProviderWebhookError` for a body it cannot read.
   */
  parseWebhook(rawBody: string, headers: WebhookHeaders): NormalizedProviderEvent;
}

/**
 * The provider is a property of a subscription's `merchantProfileKey`, so a single DI token cannot
 * select it. Every use case injects the registry, never a bare `BillingProviderPort` token.
 */
export interface BillingProviderRegistryPort {
  /**
   * For a caller that must answer the user or fail loudly (the webhook, a manager action).
   * Throws `MerchantProfileKeyNotAllowedError` or `ProviderNotSupportedError`.
   */
  resolve(merchantProfileKey: string): BillingProviderPort;

  /**
   * For a background caller (a cron job, an event handler, a service a job calls): a key with no
   * adapter yet (a US key before M28, an Asaas key whose secret is
   * unset) answers `null`, and the caller logs `billing_provider_not_supported: skipped` at `warn`
   * and moves on, so the message is acked and never retried. A key not allowed in this
   * environment still throws `MerchantProfileKeyNotAllowedError`: that is misconfiguration.
   */
  tryResolve(merchantProfileKey: string): BillingProviderPort | null;
}
