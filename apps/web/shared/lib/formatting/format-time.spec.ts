import { afterEach, describe, expect, it } from 'vitest';
import { utcDateFromISO } from './calendar-day';
import {
  formatCalendarMonthYear,
  formatDate,
  formatCalendarDateLong,
  formatDateLong,
  formatMonthYear,
  formatMonthYearRange,
  formatTime,
} from './format-time';

describe('formatTime', () => {
  it('formats a UTC date as HH:mm in America/Sao_Paulo (24h)', () => {
    expect(
      formatTime(new Date('2026-06-15T12:00:00.000Z'), 'pt-BR', 'America/Sao_Paulo', '24h'),
    ).toBe('09:00');
  });

  it('pads single-digit hours', () => {
    expect(
      formatTime(new Date('2026-06-15T08:05:00.000Z'), 'pt-BR', 'America/Sao_Paulo', '24h'),
    ).toBe('05:05');
  });

  it('uses 12h format for en locale', () => {
    const result = formatTime(
      new Date('2026-06-15T14:00:00.000Z'),
      'en',
      'America/New_York',
      '12h',
    );
    expect(result).toMatch(/10:00/);
    expect(result).toMatch(/AM|PM/i);
  });
});

describe('formatDate', () => {
  it('formats DD/MM/YYYY for BR dateFormat', () => {
    // Use noon UTC to stay unambiguously on June 15 in any UTC-offset timezone
    expect(formatDate(new Date('2026-06-15T12:00:00Z'), 'America/Sao_Paulo', 'DD/MM/YYYY')).toBe(
      '15/06/2026',
    );
  });

  it('formats MM/DD/YYYY for US dateFormat', () => {
    expect(formatDate(new Date('2026-06-15T12:00:00Z'), 'America/New_York', 'MM/DD/YYYY')).toBe(
      '06/15/2026',
    );
  });

  it('formats YYYY-MM-DD for ISO dateFormat', () => {
    expect(formatDate(new Date('2026-06-15T12:00:00Z'), 'UTC', 'YYYY-MM-DD')).toBe('2026-06-15');
  });
});

describe('formatDateLong (an instant, in the tenant time zone)', () => {
  it('formats an instant in pt-BR long format, capitalized', () => {
    expect(formatDateLong(new Date('2026-06-15T15:00:00Z'), 'pt-BR', 'America/Sao_Paulo')).toBe(
      'Segunda-feira, 15 de junho',
    );
  });

  it('formats an instant in en long format', () => {
    const result = formatDateLong(new Date('2026-06-15T15:00:00Z'), 'en', 'America/Sao_Paulo');
    expect(result).toMatch(/Monday/);
    expect(result).toMatch(/June/);
    expect(result).toMatch(/15/);
  });

  // The cancellation-deadline case: 01:00Z on the 19th is 22:00 on the 18th in São Paulo. The date
  // must agree with formatTime(), which reads the same zone.
  it('uses the tenant zone, so the day agrees with the time printed next to it', () => {
    const instant = new Date('2026-06-19T01:00:00Z');
    expect(formatDateLong(instant, 'pt-BR', 'America/Sao_Paulo')).toBe('Quinta-feira, 18 de junho');
    expect(formatTime(instant, 'pt-BR', 'America/Sao_Paulo', '24h')).toBe('22:00');
  });

  it('moves to the next day in a zone ahead of UTC', () => {
    expect(formatDateLong(new Date('2026-06-18T23:00:00Z'), 'en', 'Asia/Tokyo')).toMatch(/Friday/);
  });
});

describe('formatCalendarDateLong (a calendar day, pinned to UTC)', () => {
  it('formats a UTC-midnight day in pt-BR long format, capitalized', () => {
    expect(formatCalendarDateLong(new Date('2026-06-15T00:00:00Z'), 'pt-BR')).toBe(
      'Segunda-feira, 15 de junho',
    );
  });

  it('formats a UTC-midnight day in en long format', () => {
    const result = formatCalendarDateLong(new Date('2026-06-15T00:00:00Z'), 'en');
    expect(result).toMatch(/Monday/);
    expect(result).toMatch(/June/);
    expect(result).toMatch(/15/);
  });

  it('never shifts the day with the tenant offset (the reason it exists)', () => {
    // Midnight UTC is the evening of the 14th in São Paulo; a calendar day must still read the 15th.
    expect(formatCalendarDateLong(new Date('2026-06-15T00:00:00Z'), 'pt-BR')).toBe(
      'Segunda-feira, 15 de junho',
    );
    expect(formatDateLong(new Date('2026-06-15T00:00:00Z'), 'pt-BR', 'America/Sao_Paulo')).toBe(
      'Domingo, 14 de junho',
    );
  });
});

describe('formatMonthYear', () => {
  it('returns capitalized month + year for pt-BR', () => {
    expect(formatMonthYear(new Date('2026-06-16T00:00:00'), 'pt-BR')).toBe('Junho 2026');
  });

  it('returns English month + year for en locale', () => {
    expect(formatMonthYear(new Date('2026-01-01T00:00:00'), 'en')).toBe('January 2026');
  });

  it('capitalizes the first letter regardless of locale output', () => {
    const result = formatMonthYear(new Date('2026-06-16T00:00:00'), 'pt-BR');
    expect(result.charAt(0)).toBe(result.charAt(0).toUpperCase());
  });
});

describe('formatMonthYearRange', () => {
  const d = (iso: string): Date => new Date(`${iso}T00:00:00`);

  it('keeps the single month label when the range stays in one month', () => {
    expect(formatMonthYearRange(d('2026-10-05'), d('2026-10-18'), 'pt-BR')).toBe('Outubro 2026');
    expect(formatMonthYearRange(d('2026-10-05'), d('2026-10-18'), 'en')).toBe('October 2026');
  });

  it('shows both months and one year when crossing a month in the same year', () => {
    expect(formatMonthYearRange(d('2026-10-31'), d('2026-11-13'), 'pt-BR')).toBe(
      'Outubro – Novembro 2026',
    );
    expect(formatMonthYearRange(d('2026-10-31'), d('2026-11-13'), 'en')).toBe(
      'October – November 2026',
    );
  });

  it('shows both years when crossing a year boundary', () => {
    expect(formatMonthYearRange(d('2026-12-28'), d('2027-01-10'), 'pt-BR')).toBe(
      'Dezembro 2026 – Janeiro 2027',
    );
    expect(formatMonthYearRange(d('2026-12-28'), d('2027-01-10'), 'en')).toBe(
      'December 2026 – January 2027',
    );
  });
});

describe('formatCalendarMonthYear (a calendar day, read in UTC)', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  // Both sides of UTC: São Paulo (-3) pushed a UTC-midnight `2026-11-01` back to October with the
  // local-month formatter, and +9 pushes a late date forward.
  it.each([
    ['America/Sao_Paulo', '2026-01-01', 'Janeiro 2026'],
    ['America/Sao_Paulo', '2026-11-01', 'Novembro 2026'],
    ['America/Sao_Paulo', '2026-12-31', 'Dezembro 2026'],
    ['Asia/Tokyo', '2026-01-01', 'Janeiro 2026'],
    ['Asia/Tokyo', '2026-11-01', 'Novembro 2026'],
    ['Asia/Tokyo', '2026-12-31', 'Dezembro 2026'],
  ])('labels %s %s as %s', (tz, day, expected) => {
    process.env.TZ = tz;
    expect(formatCalendarMonthYear(utcDateFromISO(day), 'pt-BR')).toBe(expected);
  });

  it('formats in English', () => {
    expect(formatCalendarMonthYear(utcDateFromISO('2026-10-10'), 'en')).toBe('October 2026');
  });

  it('is right where the local-month formatter is wrong in a negative-offset runtime', () => {
    process.env.TZ = 'America/Sao_Paulo';
    const firstOfNovember = utcDateFromISO('2026-11-01');
    expect(formatMonthYear(firstOfNovember, 'pt-BR')).toBe('Outubro 2026');
    expect(formatCalendarMonthYear(firstOfNovember, 'pt-BR')).toBe('Novembro 2026');
  });
});
