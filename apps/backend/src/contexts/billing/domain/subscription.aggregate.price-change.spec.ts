import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { SubscriptionBuilder, SubscriptionItemBuilder } from '../../../test/builders/billing';
import type { PriceChangeQuote } from './subscription-price-change';
import { SubscriptionPriceChangeAnnounced } from './events/subscription-price-change-announced.event';

const day = (value: string): CalendarDate => CalendarDate.create(value);

const QUOTES: PriceChangeQuote[] = [
  { featureKey: 'BOOKING', tier: 'STANDARD', oldAmountMinor: 4900, newAmountMinor: 5390 },
  { featureKey: 'HOTSITE', tier: 'STANDARD', oldAmountMinor: 3900, newAmountMinor: 3900 },
  { featureKey: 'LOYALTY', tier: 'STANDARD', oldAmountMinor: 2900, newAmountMinor: 3190 },
];

const bookingAndHotsite = () => [
  new SubscriptionItemBuilder().withFeatureKey('BOOKING').build(),
  new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build(),
];

// A trial whose first invoice starts on the 15th, 2027-01-15 in the tenant's own calendar.
const trial = () =>
  new SubscriptionBuilder()
    .withStatus('TRIALING')
    .withTrialEndsAt(new Date('2027-01-15T12:00:00.000Z'))
    .withAnchorDay(15)
    .withItems(bookingAndHotsite());

const request = (effectiveFrom: string, nextPeriodPaid = false) => ({
  effectiveFrom: day(effectiveFrom),
  quotes: QUOTES,
  nextPeriodPaid,
});

const announcement = (effectiveFrom: string, nextPeriodPaid = false) => ({
  ...request(effectiveFrom, nextPeriodPaid),
  batchId: 'batch-1',
  recipientEmail: 'billing@example.test',
  correlationId: 'corr-1',
});

describe('Subscription price change (UC-112)', () => {
  describe('previewPriceChange', () => {
    it('reports only this tenant’s changed open items, with its own totals', () => {
      const subscription = trial().build();

      const preview = subscription.previewPriceChange(request('2027-02-01'));

      expect(preview?.changes).toEqual([
        {
          featureKey: 'BOOKING',
          tier: 'STANDARD',
          cycle: 'MONTHLY',
          oldAmountMinor: 4900,
          newAmountMinor: 5390,
        },
      ]);
      expect(preview?.oldMonthlyTotalMinor).toBe(8800);
      expect(preview?.newMonthlyTotalMinor).toBe(9290);
    });

    it('is null when none of the tenant’s items changes price', () => {
      const subscription = trial()
        .withItems([new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build()])
        .build();

      expect(subscription.previewPriceChange(request('2027-02-01'))).toBeNull();
    });

    it('counts only open-ended items: a feature scheduled to leave is not announced', () => {
      const leaving = new SubscriptionItemBuilder()
        .withFeatureKey('LOYALTY')
        .withEndsAt(new Date('2027-01-15T12:00:00.000Z'))
        .build();
      const subscription = trial()
        .withItems([...bookingAndHotsite(), leaving])
        .build();

      const preview = subscription.previewPriceChange(request('2027-02-01'));

      expect(preview?.changes.map((c) => c.featureKey)).toEqual(['BOOKING']);
      expect(preview?.newMonthlyTotalMinor).toBe(9290);
    });

    it('announces a feature scheduled to start (an open-ended item that has not begun)', () => {
      const starting = new SubscriptionItemBuilder()
        .withFeatureKey('LOYALTY')
        .withStartsAt(new Date('2027-01-15T12:00:00.000Z'))
        .build();
      const subscription = trial()
        .withItems([...bookingAndHotsite(), starting])
        .build();

      const preview = subscription.previewPriceChange(request('2027-02-01'));

      expect(preview?.changes.map((c) => c.featureKey)).toEqual(['BOOKING', 'LOYALTY']);
    });

    it.each(['SUSPENDED', 'exempt'] as const)('is null for a %s subscription', (kind) => {
      const builder = trial();
      const subscription =
        kind === 'SUSPENDED'
          ? builder.withStatus('SUSPENDED').withSuspension('OPERATOR', new Date()).build()
          : builder.withExempt(true).build();

      expect(subscription.previewPriceChange(request('2027-02-01'))).toBeNull();
    });

    it('raises nothing: it is the dry run', () => {
      const subscription = trial().build();

      subscription.previewPriceChange(request('2027-02-01'));

      expect(subscription.domainEvents).toHaveLength(0);
    });
  });

  describe('first affected due date', () => {
    it('is the first invoice start when the change lands before it and the trial is unpaid', () => {
      const preview = trial().build().previewPriceChange(request('2027-01-10', false));

      expect(preview?.firstAffectedDueDate.value).toBe('2027-01-15');
    });

    it('moves to the next period when the first invoice is already paid ahead', () => {
      const preview = trial().build().previewPriceChange(request('2027-01-10', true));

      expect(preview?.firstAffectedDueDate.value).toBe('2027-02-15');
    });

    it('needs the paid fact only when the first invoice starts on or after the change', () => {
      const subscription = trial().build();

      expect(subscription.needsNextPeriodPaidForPriceChange(day('2027-01-10'))).toBe(true);
      expect(subscription.needsNextPeriodPaidForPriceChange(day('2027-01-15'))).toBe(true);
      expect(subscription.needsNextPeriodPaidForPriceChange(day('2027-01-16'))).toBe(false);
    });

    it('gives the same answer either way once the first invoice starts before the change', () => {
      const subscription = trial().build();

      const unpaid = subscription.previewPriceChange(request('2027-02-01', false));
      const paid = subscription.previewPriceChange(request('2027-02-01', true));

      expect(unpaid?.firstAffectedDueDate.value).toBe('2027-02-15');
      expect(paid?.firstAffectedDueDate.value).toBe('2027-02-15');
    });

    it('steps an active tenant from the day after its current period by the anchor', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withAnchorDay(15)
        .withCurrentPeriod(
          new Date('2026-12-15T03:00:00.000Z'),
          new Date('2027-01-15T02:59:59.000Z'),
        )
        .withItems(bookingAndHotsite())
        .build();

      const preview = subscription.previewPriceChange(request('2027-02-20'));

      expect(preview?.firstAffectedDueDate.value).toBe('2027-03-15');
      expect(subscription.needsNextPeriodPaidForPriceChange(day('2027-02-20'))).toBe(false);
    });
  });

  describe('announcePriceChange', () => {
    it('raises one SubscriptionPriceChangeAnnounced with only this tenant’s data', () => {
      const subscription = trial().build();

      const raised = subscription.announcePriceChange(announcement('2027-02-01'));

      expect(raised).toBe(true);
      expect(subscription.domainEvents).toHaveLength(1);
      const [event] = subscription.domainEvents;
      expect(event).toBeInstanceOf(SubscriptionPriceChangeAnnounced);
      expect(event).toMatchObject({
        tenantId: subscription.tenantId,
        correlationId: 'corr-1',
        data: {
          currency: 'BRL',
          effectiveFrom: '2027-02-01',
          firstAffectedDueDate: '2027-02-15',
          newMonthlyTotalMinor: 9290,
          batchId: 'batch-1',
          recipientEmail: 'billing@example.test',
          changes: [expect.objectContaining({ featureKey: 'BOOKING', newAmountMinor: 5390 })],
        },
      });
    });

    it('raises nothing, and says so, for a tenant none of the changes reaches', () => {
      const subscription = trial()
        .withItems([new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build()])
        .build();

      expect(subscription.announcePriceChange(announcement('2027-02-01'))).toBe(false);
      expect(subscription.domainEvents).toHaveLength(0);
    });

    it('changes no state: the version and the status stay as they were', () => {
      const subscription = trial().withVersion(3).build();

      subscription.announcePriceChange(announcement('2027-02-01'));

      expect(subscription.version).toBe(3);
      expect(subscription.status).toBe('TRIALING');
      expect(subscription.itemsDirty).toBe(false);
    });
  });
});
