import { PURGE_PARTICIPANTS } from '../../../shared/purge/purge-participants';
import { PurgeJobInvariantError } from './errors/purge.errors';
import { TenantPurgeStep } from './tenant-purge-step';

const AT = new Date('2026-12-14T12:00:00.000Z');

describe('TenantPurgeStep', () => {
  it.each(PURGE_PARTICIPANTS)(
    'records a step for %s with its tally and no metadata',
    (participant) => {
      const step = TenantPurgeStep.record({ participant, completedAt: AT, counts: { rows: 2 } });

      expect(step).toMatchObject({ participant, counts: { rows: 2 }, metadata: null });
      expect(step.completedAt).toEqual(AT);
    },
  );

  it('keeps a plain-object metadata and copies both objects', () => {
    const counts = { rows: 1 };
    const metadata = { warning: 'W' };

    const step = TenantPurgeStep.record({
      participant: 'PROVIDER',
      completedAt: AT,
      counts,
      metadata,
    });
    counts.rows = 9;
    metadata.warning = 'changed';

    expect(step.counts).toEqual({ rows: 1 });
    expect(step.metadata).toEqual({ warning: 'W' });
  });

  it('accepts an empty tally and zero counts', () => {
    expect(
      TenantPurgeStep.record({ participant: 'BOOKING', completedAt: AT, counts: {} }).counts,
    ).toEqual({});
    expect(
      TenantPurgeStep.record({ participant: 'BOOKING', completedAt: AT, counts: { rows: 0 } })
        .counts,
    ).toEqual({ rows: 0 });
  });

  // The runtime guard exists for input a typed caller cannot produce, so the table is typed as
  // `unknown` (what `record` accepts) and needs no cast.
  it.each<[string, { participant: unknown; counts: unknown; metadata?: unknown }]>([
    ['an unknown participant', { participant: 'NOPE', counts: {} }],
    ['a negative count', { participant: 'BOOKING', counts: { rows: -1 } }],
    ['a fractional count', { participant: 'BOOKING', counts: { rows: 0.5 } }],
    ['a NaN count', { participant: 'BOOKING', counts: { rows: Number.NaN } }],
    ['an unsafe integer count', { participant: 'BOOKING', counts: { rows: 2 ** 60 } }],
    ['a string count', { participant: 'BOOKING', counts: { rows: '3' } }],
    ['array counts', { participant: 'BOOKING', counts: [1] }],
    ['array metadata', { participant: 'BOOKING', counts: {}, metadata: [1] }],
    ['scalar metadata', { participant: 'BOOKING', counts: {}, metadata: 'x' }],
  ])('rejects %s with PurgeJobInvariantError', (_name, input) => {
    expect(() => TenantPurgeStep.record({ ...input, completedAt: AT })).toThrow(
      PurgeJobInvariantError,
    );
  });

  it("owns nested metadata: mutating the caller's array or the exposed one changes nothing", () => {
    const chargeIds = ['charge-a'];
    const step = TenantPurgeStep.record({
      participant: 'PROVIDER',
      completedAt: AT,
      counts: {},
      metadata: { chargeIds },
    });

    chargeIds.push('charge-b');

    expect(step.metadata).toEqual({ chargeIds: ['charge-a'] });
    expect(() => (step.metadata?.['chargeIds'] as string[]).push('charge-c')).toThrow(
      'not extensible',
    );
    expect(step.metadata).toEqual({ chargeIds: ['charge-a'] });
  });

  it('owns nested metadata when rebuilt from storage too', () => {
    const chargeIds = ['charge-a'];
    const step = TenantPurgeStep.reconstitute({
      participant: 'PROVIDER',
      completedAt: AT,
      counts: {},
      metadata: { chargeIds },
    });

    chargeIds.push('charge-b');

    expect(step.metadata).toEqual({ chargeIds: ['charge-a'] });
  });

  it('hands out a copy of the completion instant', () => {
    const step = TenantPurgeStep.record({ participant: 'BOOKING', completedAt: AT, counts: {} });

    step.completedAt.setFullYear(1999);

    expect(step.completedAt).toEqual(AT);
  });

  it('reconstitute skips validation and keeps what storage held', () => {
    const step = TenantPurgeStep.reconstitute({
      participant: 'BOOKING',
      completedAt: AT,
      counts: { rows: -5 },
      metadata: null,
    });

    expect(step.counts).toEqual({ rows: -5 });
  });
});
