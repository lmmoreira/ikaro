import { PURGE_CHECKPOINT_MAX_BYTES } from '../../../shared/purge/tenant-purge-kit.constants';
import { PURGE_PROVIDER_UNVERIFIED_TRACK_CAP } from './billing-constants';
import {
  newCheckpoint,
  parseCheckpoint,
  withUnverifiedPayment,
  type PurgeProviderCheckpoint,
} from './purge-provider-checkpoint';

const idAt = (n: number): string => `01a2a981-c876-7a43-a939-${String(n).padStart(12, '0')}`;

const meet = (start: PurgeProviderCheckpoint, ids: number[]): PurgeProviderCheckpoint =>
  ids.reduce((state, n) => withUnverifiedPayment(state, idAt(n)), start);

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('withUnverifiedPayment', () => {
  const cap = PURGE_PROVIDER_UNVERIFIED_TRACK_CAP;
  const fresh = (): PurgeProviderCheckpoint => newCheckpoint(new Date('2026-01-01T00:00:00Z'), 0);

  it('tracks each charge once however many passes meet it', () => {
    let state = fresh();
    for (let pass = 0; pass < 5; pass += 1) state = meet(state, range(1, 60));

    expect(state.paymentUnverifiedIds).toHaveLength(60);
    expect(state.paymentUnverifiedOverflow).toBe(false);
  });

  it('counts every charge when the unverified set changes between passes', () => {
    // pass 1 sees A (unverified) while B is unavailable; pass 2 sees B while A is unavailable
    const state = meet(meet(fresh(), [2]), [1]);

    expect(state.paymentUnverifiedIds).toEqual([idAt(2), idAt(1)]);
  });

  it('returns the same checkpoint for a charge already tracked, so nothing is logged again', () => {
    const state = meet(fresh(), [1, 2]);

    expect(withUnverifiedPayment(state, idAt(1))).toBe(state);
  });

  it('flags a lower bound beyond the tracking cap and stops growing', () => {
    const state = meet(fresh(), range(1, cap + 5));

    expect(state.paymentUnverifiedIds).toHaveLength(cap);
    expect(state.paymentUnverifiedOverflow).toBe(true);
    expect(withUnverifiedPayment(state, idAt(cap + 9))).toBe(state);
  });

  it('keeps a full checkpoint inside the kit budget', () => {
    const state = meet(fresh(), range(1, cap + 5));

    expect(Buffer.byteLength(JSON.stringify(state))).toBeLessThan(PURGE_CHECKPOINT_MAX_BYTES);
  });

  it('survives the checkpoint round trip', () => {
    const state = meet(fresh(), range(1, cap + 2));

    expect(parseCheckpoint(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});
