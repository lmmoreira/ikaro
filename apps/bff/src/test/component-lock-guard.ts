import { assertHeavyLockOwned } from '../../../../scripts/heavy-lock-guard.cjs';

// A Jest setup file runs before each spec's imports. Only component specs are heavy; unit specs run freely.
if (expect.getState().testPath?.endsWith('component.spec.ts')) {
  assertHeavyLockOwned();
}
