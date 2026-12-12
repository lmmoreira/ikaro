import { describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  currencyOfCountry,
  DEFAULT_ROUND_TO_MINOR,
  earliestEffectiveDate,
  parseAmountToMinor,
  parsePercent,
  PRICE_INCREASE_MIN_DAYS,
  ROUND_TO_MINOR_OPTIONS,
} from './price-change';

describe('rounding', () => {
  it('defaults to the exact percentage to the cent (R$ 0,01), not whole reais', () => {
    expect(DEFAULT_ROUND_TO_MINOR).toBe(1);
    expect(ROUND_TO_MINOR_OPTIONS).toEqual([1, 10, 100]);
  });
});

describe('addCalendarDays', () => {
  it('crosses month and year ends', () => {
    expect(addCalendarDays('2026-12-12', 40)).toBe('2027-01-21');
    expect(addCalendarDays('2027-02-27', 2)).toBe('2027-03-01');
  });

  it('handles a leap day', () => {
    expect(addCalendarDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('earliestEffectiveDate', () => {
  it('is 40 days out for an increase', () => {
    expect(PRICE_INCREASE_MIN_DAYS).toBe(40);
    expect(earliestEffectiveDate('2026-12-12', true)).toBe('2027-01-21');
  });

  it('is tomorrow for a decrease', () => {
    expect(earliestEffectiveDate('2026-12-12', false)).toBe('2026-12-13');
  });
});

describe('parsePercent', () => {
  it.each([
    ['10', 10],
    ['-5,5', -5.5],
    [' 2.25 ', 2.25],
  ])('reads %j as %d', (text, expected) => {
    expect(parsePercent(text)).toBe(expected);
  });

  it.each(['', '  ', '0', 'abc', '1e999'])('is null for %j', (text) => {
    expect(parsePercent(text)).toBeNull();
  });
});

describe('parseAmountToMinor', () => {
  it.each([
    ['49', 4900],
    ['49,90', 4990],
    ['0.5', 50],
    ['129.99', 12999],
  ])('reads %j as %d minor units', (text, expected) => {
    expect(parseAmountToMinor(text)).toBe(expected);
  });

  it.each(['', '0', '0,00', '-1', '1.234', 'R$ 5', '1,2,3'])('is null for %j', (text) => {
    expect(parseAmountToMinor(text)).toBeNull();
  });
});

describe('currencyOfCountry', () => {
  it('pairs a country with its one currency', () => {
    expect(currencyOfCountry('BR')).toBe('BRL');
    expect(currencyOfCountry('US')).toBe('USD');
    expect(currencyOfCountry('ZZ')).toBeNull();
  });
});
