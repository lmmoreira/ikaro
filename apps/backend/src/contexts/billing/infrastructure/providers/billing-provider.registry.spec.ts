import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import {
  MerchantProfileKeyNotAllowedError,
  ProviderNotSupportedError,
} from '../../domain/errors/billing-provider.errors';
import { MERCHANT_PROFILE_KEYS } from '../../domain/merchant-profile-key';
import { AsaasBillingProvider } from './asaas-billing.provider';
import { ASAAS_SANDBOX_BASE_URL, AsaasHttpClient } from './asaas-http.client';
import { BillingProviderRegistry } from './billing-provider.registry';
import { US_FAKE_FLAVOUR } from './fake-billing.flavour';
import { FakeBillingProvider } from './fake-billing.provider';

function registryFor(appEnv: 'local' | 'staging' | 'production'): {
  registry: BillingProviderRegistry;
  fake: FakeBillingProvider;
  usdFake: FakeBillingProvider;
} {
  const fake = new FakeBillingProvider(new FixedClock());
  const usdFake = new FakeBillingProvider(new FixedClock(), US_FAKE_FLAVOUR);
  return { registry: new BillingProviderRegistry(appEnv, fake, null, usdFake), fake, usdFake };
}

describe('BillingProviderRegistry', () => {
  it.each(['local', 'staging', 'production'] as const)(
    'is built in %s: the environment rule is enforced on lookup, never at startup',
    (appEnv) => {
      expect(() => registryFor(appEnv)).not.toThrow();
    },
  );

  it.each(['local', 'staging'] as const)('resolves BRL_FAKE to the fake in %s', (appEnv) => {
    const { registry, fake } = registryFor(appEnv);

    expect(registry.resolve(MERCHANT_PROFILE_KEYS.BRL_FAKE)).toBe(fake);
  });

  it.each(['local', 'staging'] as const)(
    'resolves USD_FAKE to the USD instance in %s, never the BRL one',
    (appEnv) => {
      const { registry, fake, usdFake } = registryFor(appEnv);

      expect(registry.resolve(MERCHANT_PROFILE_KEYS.USD_FAKE)).toBe(usdFake);
      expect(registry.resolve(MERCHANT_PROFILE_KEYS.USD_FAKE)).not.toBe(fake);
    },
  );

  it('has no USD_FAKE adapter when none is provided, and never falls back to the BRL fake', () => {
    const registry = new BillingProviderRegistry(
      'local',
      new FakeBillingProvider(new FixedClock()),
    );

    expect(() => registry.resolve(MERCHANT_PROFILE_KEYS.USD_FAKE)).toThrow(
      ProviderNotSupportedError,
    );
    expect(registry.tryResolve(MERCHANT_PROFILE_KEYS.USD_FAKE)).toBeNull();
  });

  it.each([MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX, MERCHANT_PROFILE_KEYS.USD_STRIPE_TEST])(
    'has no adapter for %s yet and never falls back to the fake',
    (key) => {
      const { registry } = registryFor('local');

      expect(() => registry.resolve(key)).toThrow(ProviderNotSupportedError);
    },
  );

  it('has no adapter for an unknown key', () => {
    const { registry } = registryFor('local');

    expect(() => registry.resolve('EUR_SOMETHING')).toThrow(ProviderNotSupportedError);
  });

  it.each([
    MERCHANT_PROFILE_KEYS.BRL_FAKE,
    MERCHANT_PROFILE_KEYS.USD_FAKE,
    MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX,
  ])('rejects %s in production', (key) => {
    const { registry } = registryFor('production');

    expect(() => registry.resolve(key)).toThrow(MerchantProfileKeyNotAllowedError);
  });

  it.each([MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE, MERCHANT_PROFILE_KEYS.USD_STRIPE_LIVE])(
    'rejects the live key %s outside production',
    (key) => {
      const { registry } = registryFor('staging');

      expect(() => registry.resolve(key)).toThrow(MerchantProfileKeyNotAllowedError);
    },
  );

  it.each([MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE, MERCHANT_PROFILE_KEYS.USD_STRIPE_LIVE])(
    'accepts the live key %s in production but has no adapter for it yet',
    (key) => {
      const { registry } = registryFor('production');

      expect(() => registry.resolve(key)).toThrow(ProviderNotSupportedError);
    },
  );

  describe('tryResolve: a key with no adapter is an answer, not a failure', () => {
    it.each(['local', 'staging'] as const)('returns the fake for BRL_FAKE in %s', (appEnv) => {
      const { registry, fake } = registryFor(appEnv);

      expect(registry.tryResolve(MERCHANT_PROFILE_KEYS.BRL_FAKE)).toBe(fake);
    });

    it.each(['local', 'staging'] as const)(
      'returns the USD instance for USD_FAKE in %s',
      (appEnv) => {
        const { registry, usdFake } = registryFor(appEnv);

        expect(registry.tryResolve(MERCHANT_PROFILE_KEYS.USD_FAKE)).toBe(usdFake);
      },
    );

    it.each([MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX, MERCHANT_PROFILE_KEYS.USD_STRIPE_TEST])(
      'returns null for %s, which has no adapter yet, and never falls back to the fake',
      (key) => {
        const { registry } = registryFor('local');

        expect(registry.tryResolve(key)).toBeNull();
      },
    );

    it('returns null for an unknown key', () => {
      const { registry } = registryFor('local');

      expect(registry.tryResolve('EUR_SOMETHING')).toBeNull();
    });

    it.each([MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE, MERCHANT_PROFILE_KEYS.USD_STRIPE_LIVE])(
      'returns null for the live key %s in production, where it is allowed but has no adapter yet',
      (key) => {
        const { registry } = registryFor('production');

        expect(registry.tryResolve(key)).toBeNull();
      },
    );

    // Negative guarantee: only "no adapter" is a skip. A key that must not run here is a
    // misconfiguration and stays loud.
    it.each([MERCHANT_PROFILE_KEYS.BRL_FAKE, MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX])(
      'still throws for %s in production',
      (key) => {
        const { registry } = registryFor('production');

        expect(() => registry.tryResolve(key)).toThrow(MerchantProfileKeyNotAllowedError);
      },
    );

    it.each([MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE, MERCHANT_PROFILE_KEYS.USD_STRIPE_LIVE])(
      'still throws for the live key %s outside production',
      (key) => {
        const { registry } = registryFor('staging');

        expect(() => registry.tryResolve(key)).toThrow(MerchantProfileKeyNotAllowedError);
      },
    );
  });
});

describe('BillingProviderRegistry with the Asaas adapter (ASAAS_API_KEY is set)', () => {
  function registryWithAsaas(appEnv: 'local' | 'staging' | 'production'): {
    registry: BillingProviderRegistry;
    asaas: AsaasBillingProvider;
  } {
    const asaas = new AsaasBillingProvider(
      new AsaasHttpClient({ apiKey: 'test-key', baseUrl: ASAAS_SANDBOX_BASE_URL }),
    );
    const registry = new BillingProviderRegistry(
      appEnv,
      new FakeBillingProvider(new FixedClock()),
      asaas,
    );
    return { registry, asaas };
  }

  it.each(['local', 'staging'] as const)(
    'resolves BRL_ASAAS_SANDBOX to the Asaas adapter in %s',
    (appEnv) => {
      const { registry, asaas } = registryWithAsaas(appEnv);

      expect(registry.resolve(MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX)).toBe(asaas);
      expect(registry.tryResolve(MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX)).toBe(asaas);
    },
  );

  it('resolves BRL_ASAAS_LIVE to the Asaas adapter in production, and the sandbox key is refused there', () => {
    const { registry, asaas } = registryWithAsaas('production');

    expect(registry.resolve(MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE)).toBe(asaas);
    expect(() => registry.resolve(MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX)).toThrow(
      MerchantProfileKeyNotAllowedError,
    );
  });

  it('keeps the live key out of staging even though an adapter exists', () => {
    const { registry } = registryWithAsaas('staging');

    expect(() => registry.resolve(MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE)).toThrow(
      MerchantProfileKeyNotAllowedError,
    );
  });

  it('still serves the fake and has no adapter for the Stripe keys', () => {
    const { registry } = registryWithAsaas('local');

    expect(registry.tryResolve(MERCHANT_PROFILE_KEYS.BRL_FAKE)).not.toBeNull();
    expect(registry.tryResolve(MERCHANT_PROFILE_KEYS.USD_STRIPE_TEST)).toBeNull();
  });
});
