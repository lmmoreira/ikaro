import type { FeatureKey } from '@ikaro/validation';
import { SubscriptionBuilder, SubscriptionItemBuilder } from '../../../test/builders/billing';
import type { SelectionEntry } from './plan-selection';
import type { Subscription } from './subscription.aggregate';
import type { SubscriptionItem } from './subscription-item';

const LONG_AGO = new Date('2026-01-01T03:00:00Z');
const D = new Date('2026-12-01T03:00:00Z'); // the paid window starts here
const D2 = new Date('2027-01-01T03:00:00Z'); // and ends here

function row(featureKey: FeatureKey, startsAt: Date, endsAt: Date | null = null): SubscriptionItem {
  return new SubscriptionItemBuilder()
    .withFeatureKey(featureKey)
    .withStartsAt(startsAt)
    .withEndsAt(endsAt)
    .build();
}

const lines = (...featureKeys: FeatureKey[]): SelectionEntry[] =>
  featureKeys.map((featureKey) => ({ featureKey, tier: 'STANDARD' }));

const keys = (list: readonly SelectionEntry[]): string[] => list.map((e) => e.featureKey).sort();

function active(items: SubscriptionItem[]): Subscription {
  return new SubscriptionBuilder().withStatus('ACTIVE').withItems(items).build();
}

describe('Subscription.alignToPaidCharge (UC-114 step 4)', () => {
  it('a cancelled period charge is paid: the paid window keeps the plan it was paid for, the saved plan starts after it', () => {
    // BOOKING's removal was saved for D; the charge issued before that save (HOTSITE + BOOKING) was paid.
    const subscription = active([row('HOTSITE', LONG_AGO), row('BOOKING', LONG_AGO, D)]);

    const moved = subscription.alignToPaidCharge(D, D2, lines('HOTSITE', 'BOOKING'));

    expect(moved).toBe(true);
    const inWindow = new Date('2026-12-15T12:00:00Z');
    expect(keys(subscription.entitledAt(inWindow))).toEqual(['BOOKING', 'HOTSITE']);
    expect(keys(subscription.entitledAt(D2))).toEqual(['HOTSITE']);
    expect(keys(subscription.selection)).toEqual(['HOTSITE']);
    expect(subscription.itemsDirty).toBe(true);
  });

  it('a recovery payment keeps the charge’s plan for the paid month, then applies the smaller plan saved while suspended', () => {
    const savedAt = new Date('2026-11-20T12:00:00Z');
    const paidAt = new Date('2026-11-25T12:00:00Z');
    const monthEnd = new Date('2026-12-25T03:00:00Z');
    // After the save the plan is HOTSITE alone; the recovery charge was issued for all three.
    const subscription = active([
      row('HOTSITE', LONG_AGO),
      row('BOOKING', LONG_AGO, savedAt),
      row('LOYALTY', LONG_AGO, savedAt),
    ]);

    subscription.alignToPaidCharge(paidAt, monthEnd, lines('HOTSITE', 'BOOKING', 'LOYALTY'));

    expect(keys(subscription.entitledAt(paidAt))).toEqual(['BOOKING', 'HOTSITE', 'LOYALTY']);
    expect(keys(subscription.entitledAt(new Date('2026-12-10T12:00:00Z')))).toEqual([
      'BOOKING',
      'HOTSITE',
      'LOYALTY',
    ]);
    expect(keys(subscription.entitledAt(monthEnd))).toEqual(['HOTSITE']);
  });

  it('does nothing when the plan already holds the charge’s lines (an ordinary cancel)', () => {
    const subscription = active([row('HOTSITE', LONG_AGO), row('BOOKING', LONG_AGO)]);
    const before = subscription.items.map((i) => `${i.id}|${i.endsAt?.toISOString()}`);

    const moved = subscription.alignToPaidCharge(D, D2, lines('HOTSITE', 'BOOKING'));

    expect(moved).toBe(false);
    expect(subscription.itemsDirty).toBe(false);
    expect(subscription.items.map((i) => `${i.id}|${i.endsAt?.toISOString()}`)).toEqual(before);
  });

  it('a plan saved between the payment and its delayed webhook is aligned too: the plan must hold the lines through the whole window, not only at its start', () => {
    const paidAt = new Date('2026-11-25T12:00:00Z');
    const savedAt = new Date('2026-11-26T12:00:00Z'); // after the payment, before its webhook
    const monthEnd = new Date('2026-12-25T03:00:00Z');
    const subscription = active([
      row('HOTSITE', LONG_AGO),
      row('BOOKING', LONG_AGO, savedAt),
      row('LOYALTY', LONG_AGO, savedAt),
    ]);

    const moved = subscription.alignToPaidCharge(
      paidAt,
      monthEnd,
      lines('HOTSITE', 'BOOKING', 'LOYALTY'),
    );

    expect(moved).toBe(true);
    expect(keys(subscription.entitledAt(new Date('2026-12-10T12:00:00Z')))).toEqual([
      'BOOKING',
      'HOTSITE',
      'LOYALTY',
    ]);
    expect(keys(subscription.entitledAt(monthEnd))).toEqual(['HOTSITE']);
  });

  it('a scheduled removal at the paid window’s end survives the alignment', () => {
    // LOYALTY leaves at D (saved before the paid charge), and BOOKING leaves at D2.
    const subscription = active([
      row('HOTSITE', LONG_AGO),
      row('BOOKING', LONG_AGO, D2),
      row('LOYALTY', LONG_AGO, D),
    ]);

    subscription.alignToPaidCharge(D, D2, lines('HOTSITE', 'BOOKING', 'LOYALTY'));

    expect(keys(subscription.entitledAt(new Date('2026-12-15T12:00:00Z')))).toEqual([
      'BOOKING',
      'HOTSITE',
      'LOYALTY',
    ]);
    expect(keys(subscription.entitledAt(D2))).toEqual(['HOTSITE']);
  });

  it('a removal scheduled exactly at the window end is not a change inside the window: nothing moves when the lines already match', () => {
    const subscription = active([row('HOTSITE', LONG_AGO), row('BOOKING', LONG_AGO, D2)]);

    const moved = subscription.alignToPaidCharge(D, D2, lines('HOTSITE', 'BOOKING'));

    expect(moved).toBe(false);
    expect(subscription.itemsDirty).toBe(false);
  });

  it('does nothing for a charge with no lines (it would end every row)', () => {
    const subscription = active([row('HOTSITE', LONG_AGO), row('BOOKING', LONG_AGO)]);

    expect(subscription.alignToPaidCharge(D, D2, [])).toBe(false);
    expect(subscription.itemsDirty).toBe(false);
  });

  it.each([
    ['exempt', () => new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true)],
    [
      'suspended by the operator',
      () => new SubscriptionBuilder().withSuspension('OPERATOR', LONG_AGO),
    ],
  ])('is skipped for a subscription that is %s: no payment changes it', (_label, builder) => {
    const subscription = builder()
      .withItems([row('HOTSITE', LONG_AGO), row('BOOKING', LONG_AGO, D)])
      .build();

    expect(subscription.alignToPaidCharge(D, D2, lines('HOTSITE', 'BOOKING'))).toBe(false);
    expect(subscription.itemsDirty).toBe(false);
  });
});
