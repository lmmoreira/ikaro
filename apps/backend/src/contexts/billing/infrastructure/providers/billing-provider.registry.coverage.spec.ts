import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import {
  MERCHANT_PROFILE_KEYS,
  resolveMerchantProfileKey,
} from '../../domain/merchant-profile-key';
import { AsaasBillingProvider } from './asaas-billing.provider';
import { ASAAS_SANDBOX_BASE_URL, AsaasHttpClient } from './asaas-http.client';
import { BillingProviderRegistry } from './billing-provider.registry';
import { US_FAKE_FLAVOUR } from './fake-billing.flavour';
import { FakeBillingProvider } from './fake-billing.provider';

// A merchant profile key subscriptions can carry comes from `resolveMerchantProfileKey` (an
// environment and a country). Every background caller skips a key with no adapter at `warn`
// instead of failing, so a key that is added without its adapter would stay silent in production.
// This spec is what fails instead: every reachable key is served, or is named below.
//
// KEYS_WITHOUT_ADAPTER_YET shrinks, never grows: M28 removes the Stripe keys as it
// registers each. When it is empty this spec is the permanent guard. The Asaas keys are served
// once `ASAAS_API_KEY` is set, which the registry below is built with, as production and staging are.
const KEYS_WITHOUT_ADAPTER_YET: ReadonlySet<string> = new Set([
  MERCHANT_PROFILE_KEYS.USD_STRIPE_TEST,
  MERCHANT_PROFILE_KEYS.USD_STRIPE_LIVE,
]);

const APP_ENVS = ['local', 'staging', 'production'] as const;
const COUNTRIES = ['BR', 'US'] as const;

// One registry per environment: the environment guard rejects a live key outside production, so a
// single registry cannot answer for every key.
const reachable = APP_ENVS.flatMap((appEnv) =>
  COUNTRIES.map((country) => ({
    appEnv,
    country,
    key: resolveMerchantProfileKey(appEnv, country),
  })),
);

function registryFor(appEnv: (typeof APP_ENVS)[number]): BillingProviderRegistry {
  const asaas = new AsaasBillingProvider(
    new AsaasHttpClient({ apiKey: 'test-key', baseUrl: ASAAS_SANDBOX_BASE_URL }),
  );
  return new BillingProviderRegistry(
    appEnv,
    new FakeBillingProvider(new FixedClock()),
    asaas,
    new FakeBillingProvider(new FixedClock(), US_FAKE_FLAVOUR),
  );
}

describe('BillingProviderRegistry coverage of the merchant profile keys', () => {
  it.each(reachable)(
    '$key ($appEnv, $country) has an adapter, or is listed as having none yet',
    ({ appEnv, key }) => {
      const served = registryFor(appEnv).tryResolve(key) !== null;

      expect(served || KEYS_WITHOUT_ADAPTER_YET.has(key)).toBe(true);
    },
  );

  it.each([...KEYS_WITHOUT_ADAPTER_YET])(
    '%s is listed as having no adapter, and really has none: the list cannot go stale',
    (key) => {
      const { appEnv } = reachable.find((entry) => entry.key === key)!;

      expect(registryFor(appEnv).tryResolve(key)).toBeNull();
    },
  );

  it('every key of the catalog is reachable from an environment and a country', () => {
    const reachableKeys = new Set(reachable.map((entry) => entry.key));

    expect(
      [...Object.values(MERCHANT_PROFILE_KEYS)].filter((key) => !reachableKeys.has(key)),
    ).toEqual([]);
  });
});
