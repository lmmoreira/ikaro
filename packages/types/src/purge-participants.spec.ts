import { PURGE_PARTICIPANTS } from './purge-participants';

describe('PURGE_PARTICIPANTS', () => {
  it('lists the nine participants in the order of the database CHECK', () => {
    expect([...PURGE_PARTICIPANTS]).toEqual([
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

  it('has no duplicate', () => {
    expect(new Set(PURGE_PARTICIPANTS).size).toBe(PURGE_PARTICIPANTS.length);
  });
});
