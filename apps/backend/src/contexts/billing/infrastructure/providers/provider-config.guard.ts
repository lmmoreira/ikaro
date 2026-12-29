import type { AppEnv } from '../../../../shared/database/resolve-app-env';
import {
  MerchantProfileKeyNotAllowedError,
  ProviderApiKeyNotAllowedError,
} from '../../domain/errors/billing-provider.errors';
import { LIVE_MERCHANT_PROFILE_KEYS } from '../../domain/merchant-profile-key';

export type ProviderKeyKind = 'FAKE' | 'SANDBOX' | 'LIVE';

const LIVE_KEYS: ReadonlySet<string> = new Set(LIVE_MERCHANT_PROFILE_KEYS);

const NON_LIVE_SUFFIXES: ReadonlyArray<readonly [string, ProviderKeyKind]> = [
  ['_FAKE', 'FAKE'],
  ['_SANDBOX', 'SANDBOX'],
  ['_TEST', 'SANDBOX'],
];

/** `null` for a key this code does not know; the registry then has no adapter for it. */
export function providerKeyKind(merchantProfileKey: string): ProviderKeyKind | null {
  if (LIVE_KEYS.has(merchantProfileKey)) return 'LIVE';
  const match = NON_LIVE_SUFFIXES.find(([suffix]) => merchantProfileKey.endsWith(suffix));
  return match?.[1] ?? null;
}

/**
 * The key is a database column on the subscription, so `env.validation.ts` cannot see it; this
 * guard is where it meets `APP_ENV`. A fake, sandbox or test key never runs in production and a
 * live key never runs anywhere else.
 */
export function assertMerchantProfileKeyAllowed(appEnv: AppEnv, merchantProfileKey: string): void {
  const kind = providerKeyKind(merchantProfileKey);
  if (kind === null) return;
  const live = kind === 'LIVE';
  if (live !== (appEnv === 'production')) {
    throw new MerchantProfileKeyNotAllowedError(merchantProfileKey, appEnv);
  }
}

export type BillingApiProvider = 'ASAAS' | 'STRIPE';

export type ApiKeyKind = 'TEST' | 'LIVE';

/**
 * The prefix of every key a provider issues, per mode. One row per provider: a new key kind or a new
 * provider is a row here and its spec. Asaas has a separate host per mode, so a mismatched key fails on
 * its first call; Stripe serves both modes from one host, so for it the key's prefix is the only thing
 * that tells a test call from a live one.
 */
const API_KEY_PREFIXES: ReadonlyMap<
  BillingApiProvider,
  Readonly<Record<ApiKeyKind, readonly string[]>>
> = new Map([
  ['ASAAS', { TEST: ['$aact_hmlg_'], LIVE: ['$aact_prod_'] }],
  ['STRIPE', { TEST: ['sk_test_', 'rk_test_'], LIVE: ['sk_live_', 'rk_live_'] }],
]);

const NON_WHITESPACE_BODY = /^\S+$/;

/**
 * What a key looks like, or `UNRECOGNIZED` when it is not a key of this provider at all: another prefix
 * (a publishable `pk_` key, an organization `sk_org_` key, a `whsec_` signing secret), a prefix with no
 * body, a body holding whitespace, or an empty or blank string. Nothing is trimmed: a stray newline from
 * a bad paste must fail here, not be quietly dropped.
 */
function classifyApiKey(
  prefixes: Readonly<Record<ApiKeyKind, readonly string[]>>,
  key: string,
): ApiKeyKind | 'UNRECOGNIZED' {
  const kinds: readonly ApiKeyKind[] = ['TEST', 'LIVE'];
  const kind = kinds.find((candidate) =>
    prefixes[candidate].some(
      (prefix) => key.startsWith(prefix) && NON_WHITESPACE_BODY.test(key.slice(prefix.length)),
    ),
  );
  return kind ?? 'UNRECOGNIZED';
}

/**
 * The provider API keys are environment variables, so `env.validation.ts` can only say they are not
 * empty; this is where they meet `APP_ENV`. Production accepts only a live key and every other
 * environment only a test key, so a live key never runs in staging and a test key never runs in
 * production. An unknown provider fails closed. The thrown error never carries the key.
 */
export function assertProviderApiKeyAllowed(
  provider: BillingApiProvider,
  appEnv: AppEnv,
  key: string,
): void {
  const prefixes = API_KEY_PREFIXES.get(provider);
  const kind = prefixes === undefined ? 'UNRECOGNIZED' : classifyApiKey(prefixes, key);
  const expected: ApiKeyKind = appEnv === 'production' ? 'LIVE' : 'TEST';
  if (kind !== expected) {
    throw new ProviderApiKeyNotAllowedError(provider, kind, appEnv);
  }
}
