import { PURGE_PROVIDER_UNVERIFIED_ID_CAP } from './billing-constants';
import {
  endUnverifiedPass,
  newCheckpoint,
  parseCheckpoint,
  withUnverifiedPayment,
  type PurgeProviderCheckpoint,
} from './purge-provider-checkpoint';

const idAt = (n: number): string => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** One pass that meets the given charges in ascending id order, then ends. */
const pass = (start: PurgeProviderCheckpoint, ids: number[]): PurgeProviderCheckpoint => {
  let state = start;
  for (const n of [...ids].sort((a, b) => a - b)) state = withUnverifiedPayment(state, idAt(n));
  return endUnverifiedPass(state);
};
const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('withUnverifiedPayment', () => {
  const cap = PURGE_PROVIDER_UNVERIFIED_ID_CAP;
  const fresh = (): PurgeProviderCheckpoint => newCheckpoint(new Date('2026-01-01T00:00:00Z'), 0);

  it('keeps the ids up to the cap and counts every charge beyond it', () => {
    const state = pass(fresh(), range(1, cap + 3));

    expect(state.paymentUnverifiedIds).toHaveLength(cap);
    expect(state.paymentUnverifiedTotal).toBe(cap + 3);
  });

  it('counts a charge once however many passes meet it, over the cap included', () => {
    let state = fresh();
    for (let n = 0; n < 5; n += 1) state = pass(state, range(1, cap + 3));

    expect(state.paymentUnverifiedTotal).toBe(cap + 3);
  });

  it('counts a lower-id charge that first becomes unverified on a later pass', () => {
    let state = pass(fresh(), range(10, 10 + cap + 1));
    state = pass(state, [1, ...range(10, 10 + cap + 1)]);

    expect(state.paymentUnverifiedTotal).toBe(cap + 3);
  });

  it('raises the total only when a charge is new, which is when the step logs it', () => {
    const first = pass(fresh(), [1, 2]);
    const met = withUnverifiedPayment(withUnverifiedPayment(first, idAt(1)), idAt(2));
    const grown = withUnverifiedPayment(met, idAt(3));

    expect(met.paymentUnverifiedTotal).toBe(first.paymentUnverifiedTotal);
    expect(grown.paymentUnverifiedTotal).toBe(3);
  });

  it('ignores a charge replayed inside the same pass', () => {
    const once = withUnverifiedPayment(fresh(), idAt(5));

    expect(withUnverifiedPayment(once, idAt(5))).toBe(once);
  });

  it('survives the checkpoint round trip', () => {
    const state = withUnverifiedPayment(pass(fresh(), range(1, cap + 2)), idAt(1));

    expect(parseCheckpoint(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});
