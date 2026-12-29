import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type AppEnv, resolveAppEnv } from '../../../../shared/database/resolve-app-env';
import {
  BILLING_PROVISIONING_CONFIG,
  type BillingProvisioningConfig,
} from '../../application/ports/billing-provisioning-config.port';
import type { BillingProviderPort } from '../../application/ports/billing-provider.port';
import { AsaasBillingProvider } from '../providers/asaas-billing.provider';
import {
  ASAAS_LIVE_BASE_URL,
  ASAAS_SANDBOX_BASE_URL,
  AsaasHttpClient,
} from '../providers/asaas-http.client';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ASAAS_BILLING_PROVIDER,
  BILLING_APP_ENV,
  STRIPE_SECRET_KEY,
  USD_FAKE_BILLING_PROVIDER,
} from '../providers/billing-provider.registry';
import { US_FAKE_FLAVOUR } from '../providers/fake-billing.flavour';
import { FakeBillingProvider } from '../providers/fake-billing.provider';
import {
  assertProviderApiKeyAllowed,
  type BillingApiProvider,
} from '../providers/provider-config.guard';

// A deployment fact that is fixed for the life of the process: one plain value, read once (no port,
// no adapter), listed here to keep `billing.module.ts` under its line cap.

/** The deployment environment, resolved once from the process environment (the registry's guards read it). */
export const BILLING_APP_ENV_PROVIDER: Provider = {
  provide: BILLING_APP_ENV,
  useFactory: (): AppEnv => resolveAppEnv(process.env),
};

/**
 * What a new subscription is created from. `appEnv` is the module's own `BILLING_APP_ENV`, so Billing
 * has a single source for it; the owner slug is `PLATFORM_OWNER_TENANT_SLUG`.
 */
export const BILLING_PROVISIONING_CONFIG_PROVIDER: Provider = {
  provide: BILLING_PROVISIONING_CONFIG,
  inject: [ConfigService, BILLING_APP_ENV],
  useFactory: (config: ConfigService, appEnv: AppEnv): BillingProvisioningConfig => ({
    appEnv,
    platformOwnerSlug: config.get<string>('PLATFORM_OWNER_TENANT_SLUG') ?? null,
  }),
};

/**
 * A provider API key, read from the environment and checked against `APP_ENV`, or `null` while it is
 * unset. A key is absent only as `undefined` or `null`: an empty or blank string is a configured value
 * and reaches the rule, which refuses it, so a blank secret never reads as "no key". A key of the wrong
 * mode throws here, while the provider is built, so the revision fails to start and the previous one
 * keeps serving; the error never carries the key.
 */
function configuredApiKey(
  config: ConfigService,
  variable: string,
  provider: BillingApiProvider,
  appEnv: AppEnv,
): string | null {
  const apiKey = config.get<string | null>(variable);
  if (apiKey === undefined || apiKey === null) return null;
  assertProviderApiKeyAllowed(provider, appEnv, apiKey);
  return apiKey;
}

/**
 * The Asaas adapter, built only when `ASAAS_API_KEY` is set: before launch an unset key is the state
 * that keeps the live adapter off (the live key then has no adapter and the jobs skip it), and no boot
 * ever requires the secret. The key holds the sandbox value in staging and the live one in production
 * and the key-mode rule refuses the other one, so the base URL follows the environment and always
 * matches the key.
 */
export const ASAAS_BILLING_PROVIDER_PROVIDER: Provider = {
  provide: ASAAS_BILLING_PROVIDER,
  inject: [ConfigService, BILLING_APP_ENV],
  useFactory: (config: ConfigService, appEnv: AppEnv): BillingProviderPort | null => {
    const apiKey = configuredApiKey(config, 'ASAAS_API_KEY', 'ASAAS', appEnv);
    if (apiKey === null) return null;
    const baseUrl = appEnv === 'production' ? ASAAS_LIVE_BASE_URL : ASAAS_SANDBOX_BASE_URL;
    return new AsaasBillingProvider(new AsaasHttpClient({ apiKey, baseUrl }));
  },
};

/**
 * The Stripe API key this environment may use, or `null` while `STRIPE_SECRET_KEY` is unset (an unset
 * key is valid everywhere, the adapter is simply not served). Stripe serves test and live mode from one
 * host, so the key-mode rule is the only thing keeping a live key out of staging. The Stripe adapter's
 * factory (M28-S05) injects this token.
 */
export const STRIPE_SECRET_KEY_PROVIDER: Provider = {
  provide: STRIPE_SECRET_KEY,
  inject: [ConfigService, BILLING_APP_ENV],
  useFactory: (config: ConfigService, appEnv: AppEnv): string | null =>
    configuredApiKey(config, 'STRIPE_SECRET_KEY', 'STRIPE', appEnv),
};

/**
 * The `USD_FAKE` adapter: its own `FakeBillingProvider`, built with the Stripe flavour, so its charges
 * never mix with the BRL fake's. A factory, not an alias of the BRL class (`useExisting` is banned).
 */
export const USD_FAKE_BILLING_PROVIDER_PROVIDER: Provider = {
  provide: USD_FAKE_BILLING_PROVIDER,
  inject: [CLOCK],
  useFactory: (clock: IClock): BillingProviderPort =>
    new FakeBillingProvider(clock, US_FAKE_FLAVOUR),
};

/** Every provider this file defines: the module registers them as one group. */
export const BILLING_CONFIG_PROVIDERS: Provider[] = [
  BILLING_APP_ENV_PROVIDER,
  BILLING_PROVISIONING_CONFIG_PROVIDER,
  ASAAS_BILLING_PROVIDER_PROVIDER,
  STRIPE_SECRET_KEY_PROVIDER,
  USD_FAKE_BILLING_PROVIDER_PROVIDER,
];
