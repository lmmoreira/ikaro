import type { FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { ProviderCustomerIdentityBuilder } from '../../../../test/builders/billing';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { CLOCK } from '../../../../shared/ports/clock.port';
import { ProviderApiKeyNotAllowedError } from '../../domain/errors/billing-provider.errors';
import { AsaasBillingProvider } from '../providers/asaas-billing.provider';
import {
  ASAAS_LIVE_BASE_URL,
  ASAAS_SANDBOX_BASE_URL,
  AsaasHttpClient,
} from '../providers/asaas-http.client';
import { BILLING_APP_ENV, STRIPE_SECRET_KEY } from '../providers/billing-provider.registry';
import { FakeBillingProvider } from '../providers/fake-billing.provider';
import {
  ASAAS_BILLING_PROVIDER_PROVIDER,
  BILLING_APP_ENV_PROVIDER,
  BILLING_CONFIG_PROVIDERS,
  BILLING_PROVISIONING_CONFIG_PROVIDER,
  STRIPE_SECRET_KEY_PROVIDER,
  USD_FAKE_BILLING_PROVIDER_PROVIDER,
} from './billing-config.providers';

// The real client is kept (its base URL constants are read by the factory); only its constructor is
// replaced, so a spec can read the host and the key the factory built it with.
jest.mock('../providers/asaas-http.client', () => ({
  ...jest.requireActual('../providers/asaas-http.client'),
  AsaasHttpClient: jest.fn(),
}));

const keyOf = (prefix: string): string => `${prefix}${'x'.repeat(24)}`;

function configOf(values: Record<string, string>): ConfigService {
  return {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      if (values[key] === undefined) throw new Error(`Missing ${key}`);
      return values[key];
    },
  } as unknown as ConfigService;
}

describe('Billing config providers', () => {
  describe('BILLING_PROVISIONING_CONFIG_PROVIDER', () => {
    const factory = (BILLING_PROVISIONING_CONFIG_PROVIDER as FactoryProvider).useFactory;

    it('carries the app env it is given and the owner slug from PLATFORM_OWNER_TENANT_SLUG', () => {
      expect(factory(configOf({ PLATFORM_OWNER_TENANT_SLUG: 'ikaro' }), 'staging')).toEqual({
        appEnv: 'staging',
        platformOwnerSlug: 'ikaro',
      });
    });

    it('has no owner slug when the variable is unset', () => {
      expect(factory(configOf({}), 'local')).toEqual({ appEnv: 'local', platformOwnerSlug: null });
    });
  });

  describe('USD_FAKE_BILLING_PROVIDER_PROVIDER (M28-S02)', () => {
    const factory = (USD_FAKE_BILLING_PROVIDER_PROVIDER as FactoryProvider).useFactory;

    it('builds a FakeBillingProvider of the Stripe flavour: a customer with no email is refused', async () => {
      const provider = factory(new FixedClock());

      expect(provider).toBeInstanceOf(FakeBillingProvider);
      await expect(
        provider.ensureCustomer(
          'tenant-1',
          new ProviderCustomerIdentityBuilder().withEmail(null).build(),
          null,
        ),
      ).rejects.toMatchObject({ reason: 'EMAIL_REQUIRED' });
    });

    it('builds a new instance on every call, so no state is shared with another fake', () => {
      expect(factory(new FixedClock())).not.toBe(factory(new FixedClock()));
    });
  });

  describe('ASAAS_BILLING_PROVIDER_PROVIDER', () => {
    const factory = (ASAAS_BILLING_PROVIDER_PROVIDER as FactoryProvider).useFactory;
    const httpClient = jest.mocked(AsaasHttpClient);

    beforeEach(() => httpClient.mockClear());

    it.each(['local', 'staging', 'production'] as const)(
      'builds no adapter while ASAAS_API_KEY is unset in %s, so no boot ever needs the secret',
      (appEnv) => {
        expect(factory(configOf({}), appEnv)).toBeNull();
        expect(httpClient).not.toHaveBeenCalled();
      },
    );

    it.each(['local', 'staging'] as const)(
      'builds the adapter on the sandbox host for a sandbox key in %s',
      (appEnv) => {
        const provider = factory(configOf({ ASAAS_API_KEY: keyOf('$aact_hmlg_') }), appEnv);

        expect(provider).toBeInstanceOf(AsaasBillingProvider);
        expect(httpClient).toHaveBeenCalledWith({
          apiKey: keyOf('$aact_hmlg_'),
          baseUrl: ASAAS_SANDBOX_BASE_URL,
        });
      },
    );

    it('builds the adapter on the live host for a live key in production', () => {
      const provider = factory(configOf({ ASAAS_API_KEY: keyOf('$aact_prod_') }), 'production');

      expect(provider).toBeInstanceOf(AsaasBillingProvider);
      expect(httpClient).toHaveBeenCalledWith({
        apiKey: keyOf('$aact_prod_'),
        baseUrl: ASAAS_LIVE_BASE_URL,
      });
    });

    it.each([
      ['a live key in staging', keyOf('$aact_prod_'), 'staging'],
      ['a sandbox key in production', keyOf('$aact_hmlg_'), 'production'],
      ['a configured empty key', '', 'staging'],
      ['a configured blank key', '   ', 'production'],
    ] as const)('refuses %s and builds no client', (_name, key, appEnv) => {
      expect(() => factory(configOf({ ASAAS_API_KEY: key }), appEnv)).toThrow(
        ProviderApiKeyNotAllowedError,
      );
      expect(httpClient).not.toHaveBeenCalled();
    });
  });

  describe('STRIPE_SECRET_KEY_PROVIDER (M28-S03)', () => {
    const factory = (STRIPE_SECRET_KEY_PROVIDER as FactoryProvider).useFactory;

    it('provides the STRIPE_SECRET_KEY token S05 injects', () => {
      expect(STRIPE_SECRET_KEY_PROVIDER).toMatchObject({ provide: STRIPE_SECRET_KEY });
    });

    it.each(['local', 'staging', 'production'] as const)(
      'is null while STRIPE_SECRET_KEY is unset in %s, production included',
      (appEnv) => {
        expect(factory(configOf({}), appEnv)).toBeNull();
      },
    );

    it.each([
      ['sk_test_', 'local'],
      ['sk_test_', 'staging'],
      ['rk_test_', 'local'],
      ['rk_test_', 'staging'],
      ['sk_live_', 'production'],
      ['rk_live_', 'production'],
    ] as const)('resolves a %s key in %s', (prefix, appEnv) => {
      expect(factory(configOf({ STRIPE_SECRET_KEY: keyOf(prefix) }), appEnv)).toBe(keyOf(prefix));
    });

    it.each([
      ['a live key in staging', keyOf('sk_live_'), 'staging'],
      ['a restricted live key in local', keyOf('rk_live_'), 'local'],
      ['a test key in production', keyOf('sk_test_'), 'production'],
      ['a configured empty key', '', 'staging'],
      ['a configured blank key', '   ', 'production'],
    ] as const)('refuses %s', (_name, key, appEnv) => {
      expect(() => factory(configOf({ STRIPE_SECRET_KEY: key }), appEnv)).toThrow(
        ProviderApiKeyNotAllowedError,
      );
    });
  });

  describe('BILLING_CONFIG_PROVIDERS boot', () => {
    // Nest instantiates every provider on `compile()`, so a factory that throws is a revision that
    // fails to start. Each case sets the environment variables the deploy carries and the APP_ENV.
    let values: Record<string, string>;
    let builder: TestingModuleBuilder;

    beforeEach(() => {
      values = {};
      builder = Test.createTestingModule({
        providers: [
          ...BILLING_CONFIG_PROVIDERS,
          { provide: ConfigService, useValue: { get: (key: string) => values[key] } },
          { provide: CLOCK, useValue: new FixedClock() },
        ],
      });
    });

    it('registers both key factories', () => {
      expect(BILLING_CONFIG_PROVIDERS).toEqual(
        expect.arrayContaining([ASAAS_BILLING_PROVIDER_PROVIDER, STRIPE_SECRET_KEY_PROVIDER]),
      );
    });

    it('boots in a production-shaped config with both keys unset, the inert empty containers', async () => {
      const module = await builder
        .overrideProvider(BILLING_APP_ENV)
        .useValue('production')
        .compile();

      expect(module.get(STRIPE_SECRET_KEY)).toBeNull();
    });

    it('boots in staging with a test key for each provider', async () => {
      values = {
        ASAAS_API_KEY: keyOf('$aact_hmlg_'),
        STRIPE_SECRET_KEY: keyOf('sk_test_'),
      };

      const module = await builder.overrideProvider(BILLING_APP_ENV).useValue('staging').compile();

      expect(module.get(STRIPE_SECRET_KEY)).toBe(keyOf('sk_test_'));
    });

    it.each([
      ['Asaas', { ASAAS_API_KEY: keyOf('$aact_hmlg_') }],
      ['Stripe', { STRIPE_SECRET_KEY: keyOf('sk_test_') }],
    ] as const)('refuses to boot in production with a %s test key', async (_name, keys) => {
      values = { ...keys };

      await expect(
        builder.overrideProvider(BILLING_APP_ENV).useValue('production').compile(),
      ).rejects.toBeInstanceOf(ProviderApiKeyNotAllowedError);
    });

    it.each([
      ['Asaas', { ASAAS_API_KEY: keyOf('$aact_prod_') }],
      ['Stripe', { STRIPE_SECRET_KEY: keyOf('sk_live_') }],
    ] as const)('refuses to boot in staging with a %s live key', async (_name, keys) => {
      values = { ...keys };

      await expect(
        builder.overrideProvider(BILLING_APP_ENV).useValue('staging').compile(),
      ).rejects.toBeInstanceOf(ProviderApiKeyNotAllowedError);
    });
  });

  describe('BILLING_APP_ENV_PROVIDER', () => {
    it('resolves the environment from the process environment', () => {
      const factory = (BILLING_APP_ENV_PROVIDER as FactoryProvider).useFactory;

      expect(typeof factory()).toBe('string');
    });
  });
});
