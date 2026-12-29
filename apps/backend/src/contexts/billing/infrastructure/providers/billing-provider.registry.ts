import { Inject, Injectable, Optional } from '@nestjs/common';
import type { AppEnv } from '../../../../shared/database/resolve-app-env';
import type {
  BillingProviderPort,
  BillingProviderRegistryPort,
} from '../../application/ports/billing-provider.port';
import { ProviderNotSupportedError } from '../../domain/errors/billing-provider.errors';
import { MERCHANT_PROFILE_KEYS } from '../../domain/merchant-profile-key';
import { FakeBillingProvider } from './fake-billing.provider';
import { assertMerchantProfileKeyAllowed } from './provider-config.guard';

export const BILLING_APP_ENV = Symbol('BillingAppEnv');
/** The Asaas adapter for this environment's profile, or `null` while `ASAAS_API_KEY` is unset (the secret is the switch before launch). */
export const ASAAS_BILLING_PROVIDER = Symbol('AsaasBillingProvider');
/**
 * The Stripe API key this environment may use, already checked against `APP_ENV`, or `null` while
 * `STRIPE_SECRET_KEY` is unset (the secret is the switch before launch). The Stripe adapter's factory
 * (M28-S05) injects it; nothing else reads the raw variable.
 */
export const STRIPE_SECRET_KEY = Symbol('StripeSecretKey');
/** The in-process USD fake that `USD_FAKE` resolves to: a second `FakeBillingProvider` (Stripe flavour), never the BRL one. */
export const USD_FAKE_BILLING_PROVIDER = Symbol('UsdFakeBillingProvider');

/**
 * Resolves the adapter of a subscription's `merchantProfileKey`. The fake serves `BRL_FAKE`, the
 * USD fake `USD_FAKE`; Asaas serves `BRL_ASAAS_SANDBOX` outside production and `BRL_ASAAS_LIVE` in it,
 * once `ASAAS_API_KEY` is set; the Stripe keys arrive with M28-S05. Every other key has no adapter
 * and is refused, never silently served by the fake.
 *
 * Every adapter is registered in every environment, so the app always boots. The environment rule
 * is enforced when a key is looked up, never when the registry is built.
 */
@Injectable()
export class BillingProviderRegistry implements BillingProviderRegistryPort {
  private readonly adapters: ReadonlyMap<string, BillingProviderPort>;

  constructor(
    @Inject(BILLING_APP_ENV) private readonly appEnv: AppEnv,
    fake: FakeBillingProvider,
    @Optional() @Inject(ASAAS_BILLING_PROVIDER) asaas: BillingProviderPort | null = null,
    @Optional() @Inject(USD_FAKE_BILLING_PROVIDER) usdFake: BillingProviderPort | null = null,
  ) {
    const adapters = new Map<string, BillingProviderPort>([[MERCHANT_PROFILE_KEYS.BRL_FAKE, fake]]);
    if (usdFake !== null) adapters.set(MERCHANT_PROFILE_KEYS.USD_FAKE, usdFake);
    // The environment picks the profile (the guard keeps the other one unreachable anyway), and the
    // adapter's own base URL and key match it.
    const asaasKey =
      appEnv === 'production'
        ? MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE
        : MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX;
    if (asaas !== null) adapters.set(asaasKey, asaas);
    this.adapters = adapters;
  }

  resolve(merchantProfileKey: string): BillingProviderPort {
    const adapter = this.tryResolve(merchantProfileKey);
    if (!adapter) throw new ProviderNotSupportedError(`merchant profile key ${merchantProfileKey}`);
    return adapter;
  }

  // The environment rule still throws: only "no adapter" is a skip, never a key that must not run
  // here. It looks the key up in the map and catches nothing, so an adapter's own
  // `ProviderNotSupportedError` (an operation it lacks) is never mistaken for a missing adapter.
  tryResolve(merchantProfileKey: string): BillingProviderPort | null {
    assertMerchantProfileKeyAllowed(this.appEnv, merchantProfileKey);
    return this.adapters.get(merchantProfileKey) ?? null;
  }
}
