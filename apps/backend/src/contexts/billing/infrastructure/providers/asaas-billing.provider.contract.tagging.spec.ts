import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  casesRunOn,
  registerContractCases,
  type BillingProviderContractHarness,
  type ContractCapabilities,
} from '../../../../test/contracts/billing-provider.contract';
import { CONTRACT_CASES } from '../../../../test/contracts/billing-provider.contract-cases';
import { ASAAS_SANDBOX_CONTRACT_CAPABILITIES } from '../../../../test/contracts/asaas-sandbox-billing-provider.harness';
import { FAKE_CONTRACT_CAPABILITIES } from '../../../../test/contracts/fake-billing-provider.harness';

const TESTING_STRATEGY_DOC = join(__dirname, '../../../../../../../docs/TESTING_STRATEGY.md');
// A row of the case table: `| title | `TAG` | `capability` |` (the capability cell may be empty).
const DOCUMENTED_CASE =
  /^\| (.+) \| `(SANDBOX_LIVE|RECORDED_PAYLOAD|FAKE_ONLY)` \| (?:`(\w+)`)? \|$/;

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

  // A case the sandbox leg skips without being tagged `FAKE_ONLY` has been dropped silently.
  const silentlyDropped = (capabilities: ContractCapabilities): string[] => {
    const played = new Set(casesRunOn(capabilities, 'SANDBOX'));
    return CONTRACT_CASES.filter((row) => !played.has(row.title) && row.tag !== 'FAKE_ONLY').map(
      (row) => row.title,
    );
  };

  it('names a fake-only reason for every case the sandbox skips (no case is dropped silently)', () => {
    expect(silentlyDropped(ASAAS_SANDBOX_CONTRACT_CAPABILITIES)).toEqual([]);
  });

  it('flags a recorded case that goes missing when a capability is switched off', () => {
    const withoutSequences = { ...ASAAS_SANDBOX_CONTRACT_CAPABILITIES, methodSequences: false };

    expect(silentlyDropped(withoutSequences)).toContain('emits only RECEIVED for a Pix payment');
  });

  it('is listed in docs/TESTING_STRATEGY.md with the same tag and capability, no more and no less', () => {
    const documented = readFileSync(TESTING_STRATEGY_DOC, 'utf8')
      .split('\n')
      .map((line) => DOCUMENTED_CASE.exec(line))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => `${match[1]} | ${match[2]} | ${match[3] ?? ''}`);

    expect(documented.sort()).toEqual(
      CONTRACT_CASES.map((row) => `${row.title} | ${row.tag} | ${row.requires ?? ''}`).sort(),
    );
  });
});
