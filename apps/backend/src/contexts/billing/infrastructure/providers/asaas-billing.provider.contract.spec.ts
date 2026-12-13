import { runBillingProviderContract } from '../../../../test/contracts/billing-provider.contract';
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
