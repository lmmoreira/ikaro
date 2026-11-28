import { assertRealStorageRunEnvironment, hasVmModulesFlag } from './integration-run-guard';

describe('hasVmModulesFlag', () => {
  it('finds the flag alone or among other options, and nothing else', () => {
    expect(hasVmModulesFlag('--experimental-vm-modules')).toBe(true);
    expect(hasVmModulesFlag('--max-old-space-size=5120 --experimental-vm-modules')).toBe(true);
    expect(hasVmModulesFlag('--max-old-space-size=5120')).toBe(false);
    expect(hasVmModulesFlag('--experimental-vm-modules-extra')).toBe(false);
    expect(hasVmModulesFlag(undefined)).toBe(false);
  });
});

describe('assertRealStorageRunEnvironment', () => {
  it('accepts NODE_OPTIONS carrying the flag, alone or among others', () => {
    expect(() => assertRealStorageRunEnvironment('--experimental-vm-modules')).not.toThrow();
    expect(() =>
      assertRealStorageRunEnvironment('--max-old-space-size=5120 --experimental-vm-modules'),
    ).not.toThrow();
  });

  it.each([undefined, '', '--max-old-space-size=5120', '--experimental-vm-modules-extra'])(
    'rejects %p with a message that names the project and the script to use',
    (nodeOptions) => {
      expect(() => assertRealStorageRunEnvironment(nodeOptions)).toThrow(
        /integration-gcs.*pnpm --filter @ikaro\/backend test:integration:gcs|pnpm --filter @ikaro\/backend test:integration:gcs.*integration-gcs/s,
      );
    },
  );
});
