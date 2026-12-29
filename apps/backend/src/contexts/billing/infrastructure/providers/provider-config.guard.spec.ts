import { APP_ENVS, type AppEnv } from '../../../../shared/database/resolve-app-env';
import {
  MerchantProfileKeyNotAllowedError,
  ProviderApiKeyNotAllowedError,
} from '../../domain/errors/billing-provider.errors';
import { MERCHANT_PROFILE_KEYS } from '../../domain/merchant-profile-key';
import {
  assertMerchantProfileKeyAllowed,
  assertProviderApiKeyAllowed,
  type BillingApiProvider,
  providerKeyKind,
} from './provider-config.guard';

const NON_LIVE = [
  MERCHANT_PROFILE_KEYS.BRL_FAKE,
  MERCHANT_PROFILE_KEYS.USD_FAKE,
  MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX,
  MERCHANT_PROFILE_KEYS.USD_STRIPE_TEST,
];
const LIVE = [MERCHANT_PROFILE_KEYS.BRL_ASAAS_LIVE, MERCHANT_PROFILE_KEYS.USD_STRIPE_LIVE];
const NON_PRODUCTION = APP_ENVS.filter((env): env is AppEnv => env !== 'production');

describe('providerKeyKind', () => {
  it.each([
    ['BRL_FAKE', 'FAKE'],
    ['USD_FAKE', 'FAKE'],
    ['BRL_ASAAS_SANDBOX', 'SANDBOX'],
    ['USD_STRIPE_TEST', 'SANDBOX'],
    ['BRL_ASAAS_LIVE', 'LIVE'],
    ['USD_STRIPE_LIVE', 'LIVE'],
    ['EUR_SOMETHING', null],
  ])('classifies %s as %s', (key, expected) => {
    expect(providerKeyKind(key)).toBe(expected);
  });
});

describe('assertMerchantProfileKeyAllowed', () => {
  it.each(NON_LIVE)('rejects %s in production', (key) => {
    expect(() => assertMerchantProfileKeyAllowed('production', key)).toThrow(
      MerchantProfileKeyNotAllowedError,
    );
  });

  it.each(LIVE)('accepts %s in production', (key) => {
    expect(() => assertMerchantProfileKeyAllowed('production', key)).not.toThrow();
  });

  it.each(NON_PRODUCTION.flatMap((env) => LIVE.map((key) => [env, key] as const)))(
    'rejects a live key outside production (%s, %s)',
    (env, key) => {
      expect(() => assertMerchantProfileKeyAllowed(env, key)).toThrow(
        MerchantProfileKeyNotAllowedError,
      );
    },
  );

  it.each(NON_PRODUCTION.flatMap((env) => NON_LIVE.map((key) => [env, key] as const)))(
    'accepts a fake or sandbox key outside production (%s, %s)',
    (env, key) => {
      expect(() => assertMerchantProfileKeyAllowed(env, key)).not.toThrow();
    },
  );

  it('leaves an unknown key to the registry, which has no adapter for it', () => {
    expect(() => assertMerchantProfileKeyAllowed('production', 'EUR_SOMETHING')).not.toThrow();
  });

  it('names the key and the environment in the error', () => {
    expect(() => assertMerchantProfileKeyAllowed('production', 'BRL_FAKE')).toThrow(
      /BRL_FAKE.*production/,
    );
  });
});

// A key is a prefix and a body. The bodies are built at run time so no full key sits in the source.
const keyOf = (prefix: string): string => `${prefix}${'x'.repeat(24)}`;

const TEST_KEYS: ReadonlyArray<readonly [BillingApiProvider, string]> = [
  ['ASAAS', '$aact_hmlg_'],
  ['STRIPE', 'sk_test_'],
  ['STRIPE', 'rk_test_'],
];
const LIVE_KEYS: ReadonlyArray<readonly [BillingApiProvider, string]> = [
  ['ASAAS', '$aact_prod_'],
  ['STRIPE', 'sk_live_'],
  ['STRIPE', 'rk_live_'],
];
const PROVIDERS: readonly BillingApiProvider[] = ['ASAAS', 'STRIPE'];

describe('assertProviderApiKeyAllowed', () => {
  it.each(
    NON_PRODUCTION.flatMap((env) => TEST_KEYS.map(([p, prefix]) => [p, prefix, env] as const)),
  )('accepts a %s test key (%s) in %s', (provider, prefix, env) => {
    expect(() => assertProviderApiKeyAllowed(provider, env, keyOf(prefix))).not.toThrow();
  });

  it.each(TEST_KEYS)(
    'refuses a %s test key (%s) in production as a TEST key',
    (provider, prefix) => {
      expect(() => assertProviderApiKeyAllowed(provider, 'production', keyOf(prefix))).toThrow(
        expect.objectContaining({ name: 'ProviderApiKeyNotAllowedError', keyKind: 'TEST' }),
      );
    },
  );

  it.each(LIVE_KEYS)('accepts a %s live key (%s) in production', (provider, prefix) => {
    expect(() => assertProviderApiKeyAllowed(provider, 'production', keyOf(prefix))).not.toThrow();
  });

  it.each(
    NON_PRODUCTION.flatMap((env) => LIVE_KEYS.map(([p, prefix]) => [p, prefix, env] as const)),
  )('refuses a %s live key (%s) in %s as a LIVE key', (provider, prefix, env) => {
    expect(() => assertProviderApiKeyAllowed(provider, env, keyOf(prefix))).toThrow(
      expect.objectContaining({ name: 'ProviderApiKeyNotAllowedError', keyKind: 'LIVE' }),
    );
  });

  describe.each(APP_ENVS)('in %s, any shape that is not a key of the provider', (env) => {
    const NOT_A_KEY: ReadonlyArray<readonly [string, string]> = [
      ['a publishable key', keyOf('pk_test_')],
      ['a live publishable key', keyOf('pk_live_')],
      ['an organization key', keyOf('sk_org_')],
      ['a webhook signing secret', keyOf('whsec_')],
      ['a test prefix with an empty body', 'sk_test_'],
      ['a live prefix with an empty body', 'sk_live_'],
      ['a body holding a space', 'sk_test_abc def'],
      ['a body that starts with a space', 'sk_test_ abc'],
      ['a trailing newline', `${keyOf('sk_test_')}\n`],
      ['an Asaas body holding whitespace', '$aact_hmlg_ x'],
      ['an empty string', ''],
      ['a blank string', '   '],
    ];

    it.each(NOT_A_KEY)('refuses %s', (_name, key) => {
      for (const provider of PROVIDERS) {
        expect(() => assertProviderApiKeyAllowed(provider, env, key)).toThrow(
          ProviderApiKeyNotAllowedError,
        );
      }
    });

    it("refuses the other provider's key: an Asaas key is not a Stripe key and the reverse", () => {
      const asaas = env === 'production' ? '$aact_prod_' : '$aact_hmlg_';
      const stripe = env === 'production' ? 'sk_live_' : 'sk_test_';

      expect(() => assertProviderApiKeyAllowed('STRIPE', env, keyOf(asaas))).toThrow(
        ProviderApiKeyNotAllowedError,
      );
      expect(() => assertProviderApiKeyAllowed('ASAAS', env, keyOf(stripe))).toThrow(
        ProviderApiKeyNotAllowedError,
      );
    });

    it('fails closed for a provider it has no table row for', () => {
      const unknown: string = 'PAYPAL';

      expect(() =>
        assertProviderApiKeyAllowed(unknown as BillingApiProvider, env, keyOf('sk_test_')),
      ).toThrow(ProviderApiKeyNotAllowedError);
    });
  });

  it('names the provider, the key kind and APP_ENV in its message and never any part of the key', () => {
    const body = 'distinctive-body-1234567890';
    const key = `sk_live_${body}`;

    let thrown: unknown;
    try {
      assertProviderApiKeyAllowed('STRIPE', 'staging', key);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ProviderApiKeyNotAllowedError);
    const error = thrown as ProviderApiKeyNotAllowedError;
    expect(error.message).toBe('STRIPE API key of kind LIVE is not allowed when APP_ENV=staging');
    expect(error.message).not.toContain(body);
    expect(error.message).not.toContain('sk_live_');
    expect({ provider: error.provider, keyKind: error.keyKind, appEnv: error.appEnv }).toEqual({
      provider: 'STRIPE',
      keyKind: 'LIVE',
      appEnv: 'staging',
    });
  });
});
