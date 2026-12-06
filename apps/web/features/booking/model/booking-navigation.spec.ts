import { describe, expect, it } from 'vitest';
import { appendReturnTo, bookingActionHrefs, resolveReturnTo } from './booking-navigation';

describe('booking navigation helpers', () => {
  it('validates dashboard return urls only', () => {
    expect(resolveReturnTo('/dashboard/schedule?weekStart=2026-07-01&date=2026-07-02')).toBe(
      '/dashboard/schedule?weekStart=2026-07-01&date=2026-07-02',
    );
    expect(resolveReturnTo('/customers')).toBeNull();
    expect(resolveReturnTo(undefined)).toBeNull();
  });

  it('appends returnTo query params when present', () => {
    expect(appendReturnTo('/dashboard/bookings/123/complete', '/dashboard/schedule')).toBe(
      '/dashboard/bookings/123/complete?returnTo=%2Fdashboard%2Fschedule',
    );
    expect(appendReturnTo('/dashboard/bookings/123/complete', null)).toBe(
      '/dashboard/bookings/123/complete',
    );
  });

  describe('bookingActionHrefs', () => {
    it('sends Cancelar and the topbar back to the booking, keeping a valid returnTo, and the result to where it came from', () => {
      expect(bookingActionHrefs('b-1', '/dashboard/scheduling-exceptions')).toEqual({
        backHref: '/dashboard/bookings/b-1?returnTo=%2Fdashboard%2Fscheduling-exceptions',
        agendaHref: '/dashboard/scheduling-exceptions',
      });
    });

    it('falls back to the plain booking and the agenda when returnTo is absent', () => {
      expect(bookingActionHrefs('b-1', undefined)).toEqual({
        backHref: '/dashboard/bookings/b-1',
        agendaHref: '/dashboard/bookings',
      });
    });

    it('ignores a returnTo outside the dashboard', () => {
      expect(bookingActionHrefs('b-1', 'https://evil.example/x')).toEqual({
        backHref: '/dashboard/bookings/b-1',
        agendaHref: '/dashboard/bookings',
      });
    });
  });
});
