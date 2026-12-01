import { addDaysUTC } from '../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { SubscriptionBuilder } from '../../../test/builders/billing';
import { SubscriptionInvariantError } from './errors/billing-domain.error';

const TODAY = CalendarDate.create('2026-03-01');

describe('Subscription.isDueForIssue (UC-113)', () => {
  it('is due once the due date is within the 10-day lead, not before', () => {
    const subscription = (nextDueDate: string) =>
      new SubscriptionBuilder().withStatus('ACTIVE').withNextDueDate(nextDueDate).build();

    expect(subscription('2026-03-11').isDueForIssue(TODAY)).toBe(true);
    expect(subscription('2026-03-12').isDueForIssue(TODAY)).toBe(false);
  });

  it('stays due when the date has already passed (a missed run is caught up)', () => {
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withNextDueDate('2026-02-20')
      .build();

    expect(subscription.isDueForIssue(TODAY)).toBe(true);
  });

  it.each(['PAST_DUE', 'SUSPENDED'] as const)(
    'A4 / PAST_DUE: a %s subscription is never due, however close its date',
    (status) => {
      const subscription = new SubscriptionBuilder()
        .withStatus(status)
        .withNextDueDate('2026-03-02')
        .build();

      expect(subscription.isDueForIssue(TODAY)).toBe(false);
    },
  );

  it('A1: an exempt subscription is never due', () => {
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withExempt(true)
      .withNextDueDate('2026-03-02')
      .build();

    expect(subscription.isDueForIssue(TODAY)).toBe(false);
  });

  it('is not due without a due date', () => {
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withNextDueDate(null)
      .build();

    expect(subscription.isDueForIssue(TODAY)).toBe(false);
  });

  describe('a trial', () => {
    const trial = (nextDueDate: string, confirmed: boolean) =>
      new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withNextDueDate(nextDueDate)
        .withPlanConfirmedAt(confirmed ? new Date('2026-02-20T12:00:00Z') : null)
        .build();

    it('with a confirmed plan is invoiced as soon as the due date is within 10 days', () => {
      expect(trial('2026-03-11', true).isDueForIssue(TODAY)).toBe(true);
      expect(trial('2026-03-12', true).isDueForIssue(TODAY)).toBe(false);
    });

    it('A10: with no confirmed plan waits for the fallback day, 3 days before the end', () => {
      expect(trial('2026-03-11', false).isDueForIssue(TODAY)).toBe(false);
      expect(trial('2026-03-05', false).isDueForIssue(TODAY)).toBe(false);
      expect(trial('2026-03-04', false).isDueForIssue(TODAY)).toBe(true);
    });
  });

  describe('A5: a cancelling subscription', () => {
    // 2026-04-01 00:00 in São Paulo (UTC-3) is 03:00Z.
    const cancelling = (cancelAt: string) =>
      new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withNextDueDate('2026-04-01')
        .withCancelAt(new Date(cancelAt))
        .build();

    it('is not invoiced for a period that starts at or after cancelAt', () => {
      expect(
        cancelling('2026-04-01T03:00:00.000Z').isDueForIssue(CalendarDate.create('2026-03-25')),
      ).toBe(false);
      expect(
        cancelling('2026-03-31T12:00:00.000Z').isDueForIssue(CalendarDate.create('2026-03-25')),
      ).toBe(false);
    });

    it('is invoiced while cancelAt is still beyond the period start', () => {
      expect(
        cancelling('2026-05-01T03:00:00.000Z').isDueForIssue(CalendarDate.create('2026-03-25')),
      ).toBe(true);
    });
  });
});

describe('Subscription.nextInvoiceIssueDate (M26-S40)', () => {
  const NO_FACTS = { openInvoice: false, firstInvoicePaid: false };
  const active = () => new SubscriptionBuilder().withStatus('ACTIVE').withNextDueDate('2026-03-20');
  const confirmedTrial = () =>
    new SubscriptionBuilder()
      .withStatus('TRIALING')
      .withNextDueDate('2026-03-20')
      .withPlanConfirmedAt(new Date('2026-02-20T12:00:00Z'));

  it('an active subscription is invoiced 10 days before its due date', () => {
    expect(active().build().nextInvoiceIssueDate(TODAY, NO_FACTS)).toBe('2026-03-10');
  });

  it('a confirmed trial is invoiced 10 days before the trial ends: its first invoice', () => {
    expect(confirmedTrial().build().nextInvoiceIssueDate(TODAY, NO_FACTS)).toBe('2026-03-10');
  });

  it('an active subscription still answers when a first invoice is paid: that fact only closes a trial', () => {
    const facts = { openInvoice: false, firstInvoicePaid: true };

    expect(active().build().nextInvoiceIssueDate(TODAY, facts)).toBe('2026-03-10');
  });

  it.each([
    [
      'an unconfirmed trial plan (its day is the fallback date)',
      () => confirmedTrial().withPlanConfirmedAt(null),
    ],
    ['an exempt subscription', () => active().withExempt(true)],
    ['a PAST_DUE subscription', () => active().withStatus('PAST_DUE')],
    ['a SUSPENDED subscription', () => active().withStatus('SUSPENDED')],
    ['a subscription with no due date', () => active().withNextDueDate(null)],
    // No invoice is promised for a cancelling subscription, whatever its cancelAt is.
    ['a scheduled cancel', () => active().withCancelAt(new Date('2026-09-01T03:00:00Z'))],
  ])('answers null for %s', (_name, build) => {
    expect(build().build().nextInvoiceIssueDate(TODAY, NO_FACTS)).toBeNull();
  });

  it('answers null while an invoice is open: the page shows that one', () => {
    const facts = { openInvoice: true, firstInvoicePaid: false };

    expect(active().build().nextInvoiceIssueDate(TODAY, facts)).toBeNull();
    expect(confirmedTrial().build().nextInvoiceIssueDate(TODAY, facts)).toBeNull();
  });

  it('answers null for a trial whose first invoice is paid', () => {
    const facts = { openInvoice: false, firstInvoicePaid: true };

    expect(confirmedTrial().build().nextInvoiceIssueDate(TODAY, facts)).toBeNull();
  });

  it('answers the issue day only while it is still ahead: today and the past answer null', () => {
    const subscription = active().build(); // issue day 2026-03-10

    expect(subscription.nextInvoiceIssueDate(CalendarDate.create('2026-03-09'), NO_FACTS)).toBe(
      '2026-03-10',
    );
    expect(
      subscription.nextInvoiceIssueDate(CalendarDate.create('2026-03-10'), NO_FACTS),
    ).toBeNull();
    expect(
      subscription.nextInvoiceIssueDate(CalendarDate.create('2026-03-11'), NO_FACTS),
    ).toBeNull();
  });

  // The page's date and the job's predicate are one rule: the day answered is the first day
  // `isDueForIssue` is true, across a month edge and a year edge.
  it.each(['2026-03-20', '2026-03-05', '2027-01-05'])(
    'same rule as the issue job: for a due date of %s the answered day is the first one isDueForIssue turns true',
    (dueDate) => {
      const subscription = active().withNextDueDate(dueDate).build();
      const long = CalendarDate.create('2025-01-01');

      const issueDay = subscription.nextInvoiceIssueDate(long, NO_FACTS)!;

      expect(subscription.isDueForIssue(CalendarDate.create(issueDay))).toBe(true);
      expect(subscription.isDueForIssue(CalendarDate.create(addDaysUTC(issueDay, -1)))).toBe(false);
    },
  );
});

// A date derived from aggregate state must follow every transition that moves its inputs, not only
// the state a test builds it in (M26-S14 precedent: a fallback date that moved when the issue ran).
describe('Subscription.nextInvoiceIssueDate across transitions (M26-S40)', () => {
  const NO_FACTS = { openInvoice: false, firstInvoicePaid: false };
  const NOW = new Date('2026-03-01T15:00:00Z'); // 12:00 in São Paulo: the local day is 2026-03-01
  const active = () =>
    new SubscriptionBuilder().withStatus('ACTIVE').withNextDueDate('2026-03-20').build();

  it('confirming a trial plan turns null into the issue day', () => {
    const trial = new SubscriptionBuilder()
      .withStatus('TRIALING')
      .withNextDueDate('2026-03-20')
      .build();
    expect(trial.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBeNull();

    trial.confirmPlan(NOW);

    expect(trial.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBe('2026-03-10');
  });

  it('issuing a period moves the day one cycle forward with the due date', () => {
    const subscription = active();
    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBe('2026-03-10');

    subscription.advanceToNextPeriod(); // next_due_date 2026-03-20 → 2026-04-15 (anchor day 15)

    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBe('2026-04-05');
  });

  it('scheduling a cancel clears it, and undoing the cancel brings it back', () => {
    const subscription = active();

    subscription.scheduleCancel(new Date('2026-03-31T02:59:59.999Z'), 'corr', null);
    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBeNull();

    subscription.clearCancel(false);
    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBe('2026-03-10');
  });

  it('going PAST_DUE clears it', () => {
    const subscription = active();

    subscription.markPastDue(NOW, 'corr', null);

    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBeNull();
  });

  it('setting exempt clears it, and clearing exempt starts an unconfirmed trial: null until it is confirmed', () => {
    const subscription = active();

    subscription.setExempt(NOW, 'operator', 'corr');
    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBeNull();

    subscription.clearExempt(NOW, 'operator', false); // a new trial ending 2026-03-15
    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBeNull();

    subscription.confirmPlan(NOW);
    expect(subscription.nextInvoiceIssueDate(TODAY, NO_FACTS)).toBe('2026-03-05');
  });
});

describe('Subscription.advanceToNextPeriod', () => {
  const advance = (nextDueDate: string, anchorDay: number) => {
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withAnchorDay(anchorDay)
      .withNextDueDate(nextDueDate)
      .build();
    const window = subscription.advanceToNextPeriod();
    return { window, subscription };
  };

  it('covers the month from the due date to the day before the next anchor, and moves the due date', () => {
    const { window, subscription } = advance('2026-03-15', 15);

    expect(window.periodStart.value).toBe('2026-03-15');
    expect(window.periodEnd.value).toBe('2026-04-14');
    expect(window.nextDueDate.value).toBe('2026-04-15');
    expect(subscription.nextDueDate?.value).toBe('2026-04-15');
  });

  it('keeps the anchor day clamped to 28 across a short month (a trial ending on the 31st)', () => {
    const first = advance('2026-01-31', 28);
    expect(first.window.periodEnd.value).toBe('2026-02-27');
    expect(first.window.nextDueDate.value).toBe('2026-02-28');

    const second = advance('2026-02-28', 28);
    expect(second.window.nextDueDate.value).toBe('2026-03-28');
  });

  it('rolls over the year', () => {
    const { window } = advance('2026-12-15', 15);

    expect(window.periodEnd.value).toBe('2027-01-14');
    expect(window.nextDueDate.value).toBe('2027-01-15');
  });

  it('refuses a subscription with no due date', () => {
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withNextDueDate(null)
      .build();

    expect(() => subscription.advanceToNextPeriod()).toThrow(SubscriptionInvariantError);
  });
});
