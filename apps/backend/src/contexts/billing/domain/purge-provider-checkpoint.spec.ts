import { PURGE_PROVIDER_UNVERIFIED_ID_CAP } from './billing-constants';
import {
  newCheckpoint,
  parseCheckpoint,
  withUnverifiedPayment,
  type PurgeProviderCheckpoint,
} from './purge-provider-checkpoint';

const idAt = (n: number): string => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const walk = (start: PurgeProviderCheckpoint, count: number): PurgeProviderCheckpoint => {
  let state = start;
  for (let n = 1; n <= count; n += 1) state = withUnverifiedPayment(state, idAt(n));
  return state;
};

describe('withUnverifiedPayment', () => {
  const cap = PURGE_PROVIDER_UNVERIFIED_ID_CAP;
  const fresh = (): PurgeProviderCheckpoint => newCheckpoint(new Date('2026-01-01T00:00:00Z'), 0);

  it('keeps the ids up to the cap and counts every distinct charge beyond it', () => {
    const state = walk(fresh(), cap + 3);

    expect(state.paymentUnverifiedIds).toHaveLength(cap);
    expect(state.paymentUnverifiedTotal).toBe(cap + 3);
  });

  it('counts a charge once however many passes meet it, over the cap included', () => {
    const firstPass = walk(fresh(), cap + 3);
    const fifthPass = walk(walk(walk(walk(firstPass, cap + 3), cap + 3), cap + 3), cap + 3);

    expect(fifthPass.paymentUnverifiedTotal).toBe(cap + 3);
  });

  it('returns the same checkpoint when the charge was already counted, so nothing is logged again', () => {
    const state = walk(fresh(), cap + 1);

    expect(withUnverifiedPayment(state, idAt(1))).toBe(state);
    expect(withUnverifiedPayment(state, idAt(cap + 1))).toBe(state);
  });

  it('survives the checkpoint round trip', () => {
    const state = walk(fresh(), cap + 2);

    expect(parseCheckpoint(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});
