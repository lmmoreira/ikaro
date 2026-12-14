import {
  PURGE_PARTICIPANTS,
  type PurgeParticipant,
} from '../../../shared/purge/purge-participants';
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

  it.each([
    ['an unknown participant', { participant: 'NOPE' as PurgeParticipant, counts: {} }],
    ['a negative count', { participant: 'BOOKING' as const, counts: { rows: -1 } }],
    ['a fractional count', { participant: 'BOOKING' as const, counts: { rows: 0.5 } }],
    ['a NaN count', { participant: 'BOOKING' as const, counts: { rows: Number.NaN } }],
    ['an unsafe integer count', { participant: 'BOOKING' as const, counts: { rows: 2 ** 60 } }],
    [
      'a string count',
      { participant: 'BOOKING' as const, counts: { rows: '3' as unknown as number } },
    ],
    [
      'array counts',
      { participant: 'BOOKING' as const, counts: [1] as unknown as Record<string, number> },
    ],
    [
      'array metadata',
      {
        participant: 'BOOKING' as const,
        counts: {},
        metadata: [1] as unknown as Record<string, unknown>,
      },
    ],
    [
      'scalar metadata',
      {
        participant: 'BOOKING' as const,
        counts: {},
        metadata: 'x' as unknown as Record<string, unknown>,
      },
    ],
  ])('rejects %s with PurgeJobInvariantError', (_name, input) => {
    expect(() => TenantPurgeStep.record({ ...input, completedAt: AT })).toThrow(
      PurgeJobInvariantError,
    );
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
