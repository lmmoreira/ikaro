import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO_ROOT = join(__dirname, '../../../../../../..');
const PROVIDERS = 'apps/backend/src/contexts/billing/infrastructure/providers';
const FAKE_ADAPTER = `${PROVIDERS}/fake-billing.provider.ts`;
const ASAAS_ADAPTER = `${PROVIDERS}/asaas-billing.provider.ts`;

// Every call of the port except `parseWebhook`, which parses a body locally and reaches nothing.
const SIDE_EFFECT_CALLS = [
  'cancelCharge',
  'createCharge',
  'ensureCustomer',
  'fetchChargeStatus',
  'findChargeByPayment',
  'findChargeByReference',
  'readAccountHealth',
  'reenableWebhookQueue',
  'regeneratePaymentLink',
  'revokeAutoBilling',
  'startAutoBilling',
];

interface SideEffectPort {
  readonly interfaceName: string;
  readonly methodName: string;
  readonly adapterPaths: readonly string[];
}

const billingEntries = (): SideEffectPort[] =>
  (
    JSON.parse(
      readFileSync(join(REPO_ROOT, 'packages/architecture-check/architecture-policy.json'), 'utf8'),
    ) as { externalSideEffectPorts: SideEffectPort[] }
  ).externalSideEffectPorts.filter((entry) => entry.interfaceName === 'BillingProviderPort');

// `architecture-check` flags a registered adapter's call made inside `txManager.run()` (the
// `transactional-io` detector): a call that is not registered for the Asaas adapter is never flagged.
describe('the architecture policy for the billing provider port', () => {
  it('registers the eleven calls that reach the provider, and not the local webhook parse', () => {
    expect(
      billingEntries()
        .map((entry) => entry.methodName)
        .sort(),
    ).toEqual(SIDE_EFFECT_CALLS);
  });

  it('registers the fake and the Asaas adapter on every one of them, both files existing', () => {
    for (const entry of billingEntries()) {
      expect([entry.methodName, ...entry.adapterPaths].sort()).toEqual(
        [entry.methodName, FAKE_ADAPTER, ASAAS_ADAPTER].sort(),
      );
    }
    expect(existsSync(join(REPO_ROOT, FAKE_ADAPTER))).toBe(true);
    expect(existsSync(join(REPO_ROOT, ASAAS_ADAPTER))).toBe(true);
  });
});
