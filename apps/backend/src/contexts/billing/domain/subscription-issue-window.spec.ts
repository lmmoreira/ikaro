import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { issueDateFor, issueLeadDays } from './subscription-issue-window';

describe('issueLeadDays (UC-113)', () => {
  it('is 10 days for a confirmed trial and for an active subscription', () => {
    expect(issueLeadDays(false)).toBe(10);
  });

  it('A10: is 3 days for a trial whose plan is still unconfirmed', () => {
    expect(issueLeadDays(true)).toBe(3);
  });
});

describe('issueDateFor', () => {
  it.each([
    ['inside a month', '2026-03-20', 10, '2026-03-10'],
    ['across a month edge', '2026-03-05', 10, '2026-02-23'],
    ['across a year edge', '2027-01-05', 10, '2026-12-26'],
    ['across a leap day', '2028-03-05', 10, '2028-02-24'],
    ['the 3-day fallback lead', '2026-03-02', 3, '2026-02-27'],
  ])('subtracts calendar days %s', (_name, dueDate, leadDays, expected) => {
    expect(issueDateFor(CalendarDate.create(dueDate), leadDays)).toBe(expected);
  });
});
