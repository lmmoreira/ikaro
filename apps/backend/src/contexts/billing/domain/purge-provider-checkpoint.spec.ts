import { PURGE_CHECKPOINT_MAX_BYTES } from '../../../shared/purge/tenant-purge-kit.constants';
import {
  PURGE_PROVIDER_MAX_ATTEMPTS,
  PURGE_PROVIDER_RETRY_DELAY_MS,
  PURGE_PROVIDER_UNVERIFIED_TRACK_CAP,
} from './billing-constants';
import {
  attemptsLeft,
  newCheckpoint,
  parseCheckpoint,
  retryDelayMs,
  withUnverifiedPayment,
  type PurgeProviderCheckpoint,
} from './purge-provider-checkpoint';

const idAt = (n: number): string => `01a2a981-c876-7a43-a939-${String(n).padStart(12, '0')}`;

const meet = (start: PurgeProviderCheckpoint, ids: number[]): PurgeProviderCheckpoint =>
  ids.reduce((state, n) => withUnverifiedPayment(state, idAt(n)), start);

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('newCheckpoint', () => {
  it('starts with no complete pass, no cursor, nothing in flight and nothing counted', () => {
    expect(newCheckpoint(new Date('2026-01-01T00:00:00Z'), 7)).toEqual({
      completedPasses: 0,
      afterId: null,
      inFlightId: null,
      notBefore: null,
      startedAt: '2026-01-01T00:00:00.000Z',
      found: 7,
      paid: 0,
      paymentUnverifiedIds: [],
      paymentUnverifiedOverflow: false,
    });
  });
});

describe('parseCheckpoint', () => {
  it.each([
    ['an empty object', {}],
    ['a checkpoint with no start time', { found: 3 }],
    ['a checkpoint with no found count', { startedAt: '2026-01-01T00:00:00.000Z' }],
    ['a start time that is not text', { startedAt: 5, found: 3 }],
    ['a found count that is not a number', { startedAt: '2026-01-01T00:00:00.000Z', found: '3' }],
  ])('reads %s as a first delivery', (_label, raw) => {
    expect(parseCheckpoint(raw)).toBeNull();
  });

  it('fills every other field with its starting value when only the two required ones are stored', () => {
    expect(parseCheckpoint({ startedAt: '2026-01-01T00:00:00.000Z', found: 3 })).toEqual({
      completedPasses: 0,
      afterId: null,
      inFlightId: null,
      notBefore: null,
      startedAt: '2026-01-01T00:00:00.000Z',
      found: 3,
      paid: 0,
      paymentUnverifiedIds: [],
      paymentUnverifiedOverflow: false,
    });
  });

  it('restores a checkpoint saved mid-pass, with its cursor, in-flight charge and backoff deadline', () => {
    const midPass: PurgeProviderCheckpoint = {
      ...newCheckpoint(new Date('2026-01-01T00:00:00Z'), 4),
      completedPasses: 2,
      afterId: idAt(3),
      inFlightId: idAt(4),
      notBefore: '2026-01-01T00:00:04.000Z',
      paid: 1,
    };

    expect(parseCheckpoint(JSON.parse(JSON.stringify(midPass)))).toEqual(midPass);
  });

  it('drops an id that is not text and a flag that is not exactly true', () => {
    const parsed = parseCheckpoint({
      startedAt: '2026-01-01T00:00:00.000Z',
      found: 3,
      paymentUnverifiedIds: [idAt(1), 42, null, idAt(2)],
      paymentUnverifiedOverflow: 'true',
      completedPasses: '2',
    });

    expect(parsed?.paymentUnverifiedIds).toEqual([idAt(1), idAt(2)]);
    expect(parsed?.paymentUnverifiedOverflow).toBe(false);
    expect(parsed?.completedPasses).toBe(0);
  });

  it('reads a list that is not an array as no tracked charges', () => {
    const parsed = parseCheckpoint({
      startedAt: '2026-01-01T00:00:00.000Z',
      found: 3,
      paymentUnverifiedIds: 'x',
    });

    expect(parsed?.paymentUnverifiedIds).toEqual([]);
  });
});

describe('retryDelayMs', () => {
  it('doubles after every complete pass, from the base delay', () => {
    const base = PURGE_PROVIDER_RETRY_DELAY_MS;

    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([base, base * 2, base * 4, base * 8]);
  });

  it('never goes below the base delay, even before a pass completes', () => {
    expect(retryDelayMs(0)).toBe(PURGE_PROVIDER_RETRY_DELAY_MS);
  });
});

describe('attemptsLeft', () => {
  const after = (completedPasses: number): PurgeProviderCheckpoint => ({
    ...newCheckpoint(new Date('2026-01-01T00:00:00Z'), 1),
    completedPasses,
  });

  it('allows a pass until the maximum number of complete passes is reached', () => {
    expect(attemptsLeft(after(PURGE_PROVIDER_MAX_ATTEMPTS - 1))).toBe(true);
    expect(attemptsLeft(after(PURGE_PROVIDER_MAX_ATTEMPTS))).toBe(false);
  });
});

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
