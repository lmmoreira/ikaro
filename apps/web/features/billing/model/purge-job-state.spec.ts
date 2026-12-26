import { describe, expect, it } from 'vitest';
import type { BillingOperatorPurgeJobDto } from '@ikaro/types';
import {
  isPurgeJobInFlight,
  PURGE_JOB_STATE,
  purgeJobForLink,
  purgeJobStateOf,
} from './purge-job-state';

const job = (over: Partial<BillingOperatorPurgeJobDto> = {}): BillingOperatorPurgeJobDto => ({
  id: 'job-1',
  status: 'IN_PROGRESS',
  reason: 'OPERATOR',
  requestedAt: '2026-12-14T10:32:00.000Z',
  completedParticipants: 4,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
  ...over,
});

describe('purgeJobStateOf', () => {
  it.each([
    ['REQUESTED', false, 'IN_PROGRESS'],
    ['IN_PROGRESS', false, 'IN_PROGRESS'],
    ['REQUESTED', true, 'STALLED'],
    ['IN_PROGRESS', true, 'STALLED'],
    ['FAILED', false, 'FAILED'],
    ['COMPLETED', false, 'COMPLETED'],
  ] as const)('%s with stalled=%s is %s', (status, stalled, expected) => {
    expect(purgeJobStateOf(job({ status, stalled }))).toBe(expected);
  });

  it('NEGATIVE: a finished job is never stalled, whatever the flag says', () => {
    expect(purgeJobStateOf(job({ status: 'FAILED', stalled: true }))).toBe('FAILED');
    expect(purgeJobStateOf(job({ status: 'COMPLETED', stalled: true }))).toBe('COMPLETED');
  });

  it('allows a retry for a failed or stalled job only', () => {
    expect(PURGE_JOB_STATE.FAILED.canRetry).toBe(true);
    expect(PURGE_JOB_STATE.STALLED.canRetry).toBe(true);
    expect(PURGE_JOB_STATE.IN_PROGRESS.canRetry).toBe(false);
    expect(PURGE_JOB_STATE.COMPLETED.canRetry).toBe(false);
  });
});

describe('isPurgeJobInFlight', () => {
  it('is true for running and stalled jobs, false for failed, completed and none', () => {
    expect(isPurgeJobInFlight(job())).toBe(true);
    expect(isPurgeJobInFlight(job({ stalled: true }))).toBe(true);
    expect(isPurgeJobInFlight(job({ status: 'FAILED' }))).toBe(false);
    expect(isPurgeJobInFlight(job({ status: 'COMPLETED' }))).toBe(false);
    expect(isPurgeJobInFlight(null)).toBe(false);
    expect(isPurgeJobInFlight(undefined)).toBe(false);
  });
});

describe('purgeJobForLink', () => {
  it('returns the job only when its id is the one the link named', () => {
    expect(purgeJobForLink(job(), 'job-1')?.id).toBe('job-1');
    expect(purgeJobForLink(job({ status: 'COMPLETED' }), 'job-1')?.status).toBe('COMPLETED');
  });

  it.each([
    ['a different id', job(), 'job-2'],
    ['an empty id', job(), ''],
    ['no job', null, 'job-1'],
    ['an absent result', undefined, 'job-1'],
  ])('NEGATIVE: %s is not a job', (_label, found, expected) => {
    expect(purgeJobForLink(found, expected)).toBeNull();
  });
});
