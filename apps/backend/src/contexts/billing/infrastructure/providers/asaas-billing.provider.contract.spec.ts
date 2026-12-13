import {
  casesRunOn,
  runBillingProviderContract,
} from '../../../../test/contracts/billing-provider.contract';
import { CONTRACT_CASES } from '../../../../test/contracts/billing-provider.contract-cases';
import {
  ASAAS_SANDBOX_CONTRACT_CAPABILITIES,
  asaasSandboxHarness,
} from '../../../../test/contracts/asaas-sandbox-billing-provider.harness';

// The nightly job (`nightly-billing-contract.yml`) sets the key; a run without it, the PR gate
// included, has nothing to play, so it is skipped rather than failed. The sandbox is a shared,
// persistent account: every case names its own run-unique references.
const API_KEY = process.env['ASAAS_API_KEY_SANDBOX'];
const describeWithKey = API_KEY ? describe : describe.skip;

describeWithKey('AsaasBillingProvider against the contract suite (sandbox)', () => {
  runBillingProviderContract(
    'AsaasBillingProvider (sandbox)',
    () => asaasSandboxHarness(API_KEY as string),
    ASAAS_SANDBOX_CONTRACT_CAPABILITIES,
    'SANDBOX',
  );
});

// Runs with or without the key: the sandbox leg itself is skipped where there is no key to play it.
describe('the sandbox leg of the billing provider contract', () => {
  it('plays no case that only the fake can produce, and every sandbox or recorded one', () => {
    const played = casesRunOn(ASAAS_SANDBOX_CONTRACT_CAPABILITIES, 'SANDBOX');
    const tagOf = (title: string) => CONTRACT_CASES.find((row) => row.title === title)?.tag;

    expect(played.length).toBeGreaterThan(0);
    expect(played.filter((title) => tagOf(title) === 'FAKE_ONLY')).toEqual([]);
    expect(played).toEqual(
      CONTRACT_CASES.filter((row) => row.tag !== 'FAKE_ONLY').map((row) => row.title),
    );
  });
});
