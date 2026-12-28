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
describe('FakeBillingProvider against the contract suite', () => {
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
