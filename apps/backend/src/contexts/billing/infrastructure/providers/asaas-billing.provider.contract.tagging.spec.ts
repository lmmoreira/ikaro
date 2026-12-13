import {
  casesRunOn,
  registerContractCases,
  type BillingProviderContractHarness,
} from '../../../../test/contracts/billing-provider.contract';
import { CONTRACT_CASES } from '../../../../test/contracts/billing-provider.contract-cases';
import { ASAAS_SANDBOX_CONTRACT_CAPABILITIES } from '../../../../test/contracts/asaas-sandbox-billing-provider.harness';
import { FAKE_CONTRACT_CAPABILITIES } from '../../../../test/contracts/fake-billing-provider.harness';

// The audit of the contract suite: it enumerates what the suite registers without playing a case.
function registeredTitles(): string[] {
  const titles: string[] = [];
  const never = (): BillingProviderContractHarness => {
    throw new Error('the audit plays no case');
  };
  registerContractCases(never, (title) => titles.push(title));
  return titles;
}

describe('the billing provider contract suite: every case is tagged', () => {
  it('registers exactly the cases of the case registry, each once', () => {
    const titles = registeredTitles();

    expect(new Set(titles).size).toBe(titles.length);
    expect([...titles].sort()).toEqual(CONTRACT_CASES.map((row) => row.title).sort());
  });

  it('gives every case one of the three tags', () => {
    expect(
      CONTRACT_CASES.map((row) => row.tag).every((tag) =>
        ['SANDBOX_LIVE', 'RECORDED_PAYLOAD', 'FAKE_ONLY'].includes(tag),
      ),
    ).toBe(true);
  });

  it('plays every case on the fake', () => {
    expect(casesRunOn(FAKE_CONTRACT_CAPABILITIES, 'FAKE').sort()).toEqual(
      CONTRACT_CASES.map((row) => row.title).sort(),
    );
  });

  it('plays on the sandbox exactly the cases tagged for it, and none that is fake-only or needs a capability it lacks', () => {
    const played = casesRunOn(ASAAS_SANDBOX_CONTRACT_CAPABILITIES, 'SANDBOX');

    expect(played.sort()).toEqual(
      CONTRACT_CASES.filter(
        (row) =>
          row.tag !== 'FAKE_ONLY' &&
          (row.requires === undefined || ASAAS_SANDBOX_CONTRACT_CAPABILITIES[row.requires]),
      )
        .map((row) => row.title)
        .sort(),
    );
    expect(played.length).toBeGreaterThan(0);
  });

  it('names a fake-only reason for every case the sandbox skips (no case is dropped silently)', () => {
    const played = new Set(casesRunOn(ASAAS_SANDBOX_CONTRACT_CAPABILITIES, 'SANDBOX'));
    const skipped = CONTRACT_CASES.filter((row) => !played.has(row.title));

    expect(skipped.every((row) => row.tag === 'FAKE_ONLY' || row.requires !== undefined)).toBe(
      true,
    );
  });
});
