import { runBillingProviderContract } from '../../../../test/contracts/billing-provider.contract';
import {
  BR_FAKE_CONTRACT_FLAVOUR,
  fakeBillingHarness,
  US_FAKE_CONTRACT_FLAVOUR,
} from '../../../../test/contracts/fake-billing-provider.harness';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { US_FAKE_FLAVOUR } from './fake-billing.flavour';
import { FakeBillingProvider } from './fake-billing.provider';

const NOW = new Date('2026-11-11T12:00:00.000Z');

// Each fake flavour runs the whole suite its capabilities allow; the audit (`...contract.tagging.spec`)
// proves that together they play every case and that no case is skipped except by a declared capability.
// The Stripe-shaped capabilities the BRL fake does not have: its provider's events name the charge.
const STRIPE_ONLY_CAPABILITIES = ['emailRequired', 'invoiceLifecycle', 'paymentKeyedEvents'];

describe('FakeBillingProvider against the contract suite', () => {
  // The BRL fake runs the suite as before the USD flavour existed: nothing Asaas does is narrowed
  // (auto-billing, the R$ 5 minimum, location and due-date checks, the tax id, Pix and boleto).
  it('keeps every capability the BRL fake had: only the Stripe-shaped ones are off', () => {
    const off = Object.entries(BR_FAKE_CONTRACT_FLAVOUR.capabilities)
      .filter(([, on]) => !on)
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b));

    expect(off).toEqual(STRIPE_ONLY_CAPABILITIES);
  });

  runBillingProviderContract(
    'FakeBillingProvider (BRL_FAKE)',
    () => {
      const clock = new FixedClock(NOW);
      return fakeBillingHarness(new FakeBillingProvider(clock), clock);
    },
    BR_FAKE_CONTRACT_FLAVOUR.capabilities,
  );

  runBillingProviderContract(
    'FakeBillingProvider (USD_FAKE)',
    () => {
      const clock = new FixedClock(NOW);
      return fakeBillingHarness(
        new FakeBillingProvider(clock, US_FAKE_FLAVOUR),
        clock,
        US_FAKE_CONTRACT_FLAVOUR,
      );
    },
    US_FAKE_CONTRACT_FLAVOUR.capabilities,
  );
});
