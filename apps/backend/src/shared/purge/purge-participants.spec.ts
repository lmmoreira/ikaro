import {
  isPurgeParticipant,
  NON_ROOT_PURGE_PARTICIPANTS,
  PURGE_PARTICIPANTS,
  ROOT_PURGE_PARTICIPANT,
} from './purge-participants';
import { PURGE_REASONS } from './purge-reason';

describe('purge participants and reasons', () => {
  // The order of CHK_billing_tenant_purge_steps_participant (migration 1748500000039): the
  // integration spec proves the CHECK accepts each one, this pins the TypeScript copy.
  it('lists exactly the nine participants of the CHECK, in its order', () => {
    expect(PURGE_PARTICIPANTS).toEqual([
      'BOOKING',
      'CUSTOMER',
      'STAFF',
      'LOYALTY',
      'NOTIFICATION',
      'PLATFORM',
      'BILLING',
      'STORAGE',
      'PROVIDER',
    ]);
  });

  it('lists exactly the three reasons of CHK_billing_tenant_purge_jobs_reason', () => {
    expect(PURGE_REASONS).toEqual(['SUSPENSION_AGE', 'SELF_SERVICE_DISCARD', 'OPERATOR_REQUEST']);
  });

  it('treats PLATFORM as the root and the other eight as the participants that precede it', () => {
    expect(ROOT_PURGE_PARTICIPANT).toBe('PLATFORM');
    expect(NON_ROOT_PURGE_PARTICIPANTS).toHaveLength(8);
    expect(NON_ROOT_PURGE_PARTICIPANTS).not.toContain('PLATFORM');
  });

  it.each([
    ['BOOKING', true],
    ['PROVIDER', true],
    ['booking', false],
    ['', false],
    [undefined, false],
    [7, false],
  ])('isPurgeParticipant(%p) is %p', (value, expected) => {
    expect(isPurgeParticipant(value)).toBe(expected);
  });
});
