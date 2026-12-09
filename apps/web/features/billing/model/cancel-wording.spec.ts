import { describe, expect, it } from 'vitest';
import { cancelWordingOf, isScheduledWording } from './cancel-wording';

const DATE = '2026-11-10T02:59:59.999Z';

describe('cancelWordingOf', () => {
  it.each([
    ['ACTIVE with a paid-through date', 'ACTIVE', true, DATE, 'SCHEDULED'],
    [
      'a TRIALING subscription with its first month paid',
      'TRIALING',
      true,
      DATE,
      'SCHEDULED_TRIAL',
    ],
    ['a TRIALING subscription with nothing paid', 'TRIALING', false, null, 'IMMEDIATE_TRIAL'],
    ['PAST_DUE', 'PAST_DUE', true, null, 'IMMEDIATE_NEUTRAL'],
    ['ACTIVE whose paid period already ended', 'ACTIVE', true, null, 'IMMEDIATE_NEUTRAL'],
    ['ACTIVE that never paid and has no date', 'ACTIVE', false, null, 'IMMEDIATE_NEUTRAL'],
    // The two fields are different facts: a paid trial whose date is missing must never be worded as
    // "nada foi cobrado".
    ['a paid TRIALING subscription with no date', 'TRIALING', true, null, 'IMMEDIATE_NEUTRAL'],
    // A date wins over an unpaid flag: the POST will schedule, so the page must not say "immediate".
    [
      'a TRIALING subscription with a date but an unpaid flag',
      'TRIALING',
      false,
      DATE,
      'SCHEDULED_TRIAL',
    ],
  ] as const)('%s → %s', (_name, status, firstChargePaid, cancelEffectiveAt, expected) => {
    expect(cancelWordingOf({ status, firstChargePaid, cancelEffectiveAt })).toBe(expected);
  });
});

describe('isScheduledWording', () => {
  it.each([
    ['SCHEDULED', true],
    ['SCHEDULED_TRIAL', true],
    ['IMMEDIATE_TRIAL', false],
    ['IMMEDIATE_NEUTRAL', false],
  ] as const)('%s → %s', (wording, expected) => {
    expect(isScheduledWording(wording)).toBe(expected);
  });
});
