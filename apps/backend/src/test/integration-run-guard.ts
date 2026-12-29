// A spec that talks to the real storage emulator cannot run without `--experimental-vm-modules`:
// @google-cloud/storage's transitive teeny-request does an unconditional dynamic
// import('node-fetch') (pure ESM), which Jest's default CJS mode rejects with "A dynamic import
// callback was invoked without --experimental-vm-modules". That flag makes Jest retain about a
// third more heap and run about a third slower for every suite it covers, so only the
// `integration-gcs` project runs with it (`test:integration:gcs`); every other integration spec
// runs without it (`test:integration:main`; locally both go through `pnpm local:int`). A real-storage spec run without the flag (a bare
// `jest ...`, an IDE runner, or a spec placed in the wrong project) used to fail in the middle of
// the spec while the same suite passed through the script: it looked like a flake, and was an
// invocation difference. Failing before the spec starts, with the way out in the message, makes
// that a deterministic, self-explaining error.
// (docs/TESTING_STRATEGY.md § Real-GCS-emulator integration tests (opt-in `useRealStorage`))
export const VM_MODULES_FLAG = '--experimental-vm-modules';

export function hasVmModulesFlag(nodeOptions: string | undefined): boolean {
  return (nodeOptions ?? '').split(/\s+/).includes(VM_MODULES_FLAG);
}

export function assertRealStorageRunEnvironment(nodeOptions: string | undefined): void {
  if (hasVmModulesFlag(nodeOptions)) return;
  throw new Error(
    `A spec that uses the real storage emulator must run with NODE_OPTIONS="${VM_MODULES_FLAG}" ` +
      '(see docs/TESTING_STRATEGY.md). Run it through `pnpm local:int backend <path>`: ' +
      'those specs are the ones whose file name contains `gcs`, in the ' +
      '`integration-gcs` Jest project, so a new real-storage spec is named that way.',
  );
}
