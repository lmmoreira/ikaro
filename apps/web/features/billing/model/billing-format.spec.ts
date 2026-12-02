import { afterEach, describe, expect, it } from 'vitest';
import { createBillingFormatters } from './billing-format';

const BR = {
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
} as const;

describe('createBillingFormatters', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  describe('money', () => {
    it('converts minor to major units of the summary currency', () => {
      expect(createBillingFormatters(BR).money(24500)).toBe('R$ 245,00');
    });

    it('uses the summary currency, not the page locale', () => {
      const usd = createBillingFormatters({ ...BR, locale: 'en', currency: 'USD' });

      expect(usd.money(9800)).toBe('$98.00');
    });
  });

  describe('day (a calendar day)', () => {
    // The first of the month is the edge: a UTC-midnight Date read in a negative-offset runtime would
    // show the 31st of the previous month.
    it.each(['America/Sao_Paulo', 'Asia/Tokyo', 'UTC'])('does not shift 2026-11-01 in %s', (tz) => {
      process.env.TZ = tz;

      expect(createBillingFormatters(BR).day('2026-11-01')).toBe('01/11/2026');
    });

    it('follows the date format', () => {
      const us = createBillingFormatters({ ...BR, dateFormat: 'MM/DD/YYYY' });

      expect(us.day('2026-11-20')).toBe('11/20/2026');
    });
  });

  describe('instant', () => {
    it('reads the instant in the subscription time zone, whatever the runtime zone', () => {
      process.env.TZ = 'Asia/Tokyo';

      // 02:59:59.999Z on the 10th is 23:59 on the 9th in São Paulo: the last day of access.
      expect(createBillingFormatters(BR).instant('2026-11-10T02:59:59.999Z')).toBe('09/11/2026');
    });

    it('uses another subscription zone when the summary says so', () => {
      const ny = createBillingFormatters({ ...BR, timezone: 'America/New_York' });

      expect(ny.instant('2026-11-10T02:59:59.999Z')).toBe('09/11/2026');
      expect(ny.instant('2026-11-10T06:00:00.000Z')).toBe('10/11/2026');
    });
  });

  describe('monthYear', () => {
    it('labels the calendar month of a stored day', () => {
      process.env.TZ = 'America/Sao_Paulo';

      expect(createBillingFormatters(BR).monthYear('2026-11-01')).toBe('Novembro 2026');
    });
  });

  describe('daysUntil', () => {
    it('counts calendar days in the subscription zone, not 24-hour blocks', () => {
      const f = createBillingFormatters(BR);
      // Trial ends 2026-12-01 at 03:00Z (midnight in São Paulo, the 1st); it is 23:00 local on the 28th.
      const now = new Date('2026-11-29T02:00:00.000Z');

      expect(f.daysUntil('2026-12-01T03:00:00.000Z', now)).toBe(3);
    });

    it('is 0 on the day itself and negative afterwards', () => {
      const f = createBillingFormatters(BR);
      const now = new Date('2026-12-01T15:00:00.000Z');

      expect(f.daysUntil('2026-12-01T20:00:00.000Z', now)).toBe(0);
      expect(f.daysUntil('2026-11-29T20:00:00.000Z', now)).toBe(-2);
    });
  });
});
