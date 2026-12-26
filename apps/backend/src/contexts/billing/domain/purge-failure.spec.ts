import { parsePurgeLastError } from './purge-failure';

describe('parsePurgeLastError', () => {
  it('reads_participant_code_and_constraint', () => {
    expect(parsePurgeLastError('[BOOKING] FK_VIOLATION fk_booking_customer')).toEqual({
      participant: 'BOOKING',
      code: 'FK_VIOLATION',
      constraint: 'fk_booking_customer',
    });
  });

  it('reads_a_failure_with_no_constraint', () => {
    expect(parsePurgeLastError('[STORAGE] DATA_ERROR')).toEqual({
      participant: 'STORAGE',
      code: 'DATA_ERROR',
    });
  });

  it.each([
    ['null', null],
    ['empty', ''],
    ['free text', 'connection reset by peer for ana@example.com'],
    ['an unknown participant', '[NOPE] FK_VIOLATION x'],
    ['an unknown code', '[BOOKING] SOMETHING_ELSE x'],
    ['a message after the constraint', '[BOOKING] FK_VIOLATION x and more text'],
  ])(
    'NEGATIVE: %s is no failure and never throws, so no raw text reaches the list',
    (_n, value) => {
      expect(parsePurgeLastError(value)).toBeNull();
    },
  );
});
