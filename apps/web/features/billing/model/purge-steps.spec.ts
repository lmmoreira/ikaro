import { describe, expect, it } from 'vitest';
import type { BillingOperatorPurgeJobDto } from '@ikaro/types';
import { purgeStepRows } from './purge-steps';

const job = (over: Partial<BillingOperatorPurgeJobDto> = {}): BillingOperatorPurgeJobDto => ({
  id: 'job-1',
  status: 'IN_PROGRESS',
  reason: 'OPERATOR',
  requestedAt: '2026-12-14T10:32:00.000Z',
  completedParticipants: 0,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
  ...over,
});
const at = '2026-12-14T10:40:00.000Z';

describe('purgeStepRows', () => {
  it('lists the eight non-root participants in the CHECK order, then PLATFORM last', () => {
    const rows = purgeStepRows(job());
    expect(rows.map((row) => row.participant)).toEqual([
      'BOOKING',
      'CUSTOMER',
      'STAFF',
      'LOYALTY',
      'NOTIFICATION',
      'BILLING',
      'STORAGE',
      'PROVIDER',
      'PLATFORM',
    ]);
    expect(new Set(rows.map((row) => row.participant)).size).toBe(9);
    expect(rows.every((row) => row.known)).toBe(true);
  });

  it('marks the recorded steps and nothing else', () => {
    const rows = purgeStepRows(
      job({
        steps: [
          { participant: 'BOOKING', completedAt: at },
          { participant: 'STAFF', completedAt: at },
        ],
      }),
    );
    expect(rows.filter((row) => row.recorded).map((row) => row.participant)).toEqual([
      'BOOKING',
      'STAFF',
    ]);
  });

  it('marks the failed participant', () => {
    const rows = purgeStepRows(job({ status: 'FAILED', failedParticipant: 'BOOKING' }));
    expect(rows.find((row) => row.failed)?.participant).toBe('BOOKING');
    expect(rows.filter((row) => row.failed)).toHaveLength(1);
  });

  it('keeps a participant this build does not know, by its raw code, before PLATFORM', () => {
    const rows = purgeStepRows(job({ steps: [{ participant: 'ANALYTICS', completedAt: at }] }));
    const codes = rows.map((row) => row.participant);
    expect(codes).toHaveLength(10);
    expect(codes.at(-1)).toBe('PLATFORM');
    expect(codes.at(-2)).toBe('ANALYTICS');
    expect(rows.find((row) => row.participant === 'ANALYTICS')).toMatchObject({
      known: false,
      recorded: true,
    });
  });

  it('lists an unknown failed participant once', () => {
    const rows = purgeStepRows(job({ status: 'FAILED', failedParticipant: 'ANALYTICS' }));
    expect(rows.filter((row) => row.participant === 'ANALYTICS')).toHaveLength(1);
    expect(rows.find((row) => row.participant === 'ANALYTICS')?.failed).toBe(true);
  });
});
