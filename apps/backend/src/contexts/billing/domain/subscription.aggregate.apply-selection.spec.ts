import type { FeatureKey } from '@ikaro/validation';
import { SubscriptionBuilder, SubscriptionItemBuilder } from '../../../test/builders/billing';
import {
  PlanAlreadyConfirmedError,
  PlanChangeNotAllowedError,
  type PlanChangeNotAllowedReason,
  PlanEmptyError,
  FeatureDependencyUnmetError,
} from './errors/billing-domain.error';
import type { FeatureTier } from './feature-price.aggregate';
import type { SelectionEntry } from './plan-selection';
import type { Subscription } from './subscription.aggregate';
import type { SubscriptionItem } from './subscription-item';

const LONG_AGO = new Date('2026-01-01T03:00:00Z');
const D = new Date('2026-12-01T03:00:00Z'); // the next unpaid period starts here
const D2 = new Date('2027-01-01T03:00:00Z'); // the period after it

function row(
  featureKey: FeatureKey,
  startsAt: Date,
  endsAt: Date | null = null,
  tier: FeatureTier = 'STANDARD',
): SubscriptionItem {
  return new SubscriptionItemBuilder()
    .withFeatureKey(featureKey)
    .withTier(tier)
    .withStartsAt(startsAt)
    .withEndsAt(endsAt)
    .build();
}

const entry = (featureKey: FeatureKey, tier: FeatureTier = 'STANDARD'): SelectionEntry => ({
  featureKey,
  tier,
});

const keys = (list: readonly SelectionEntry[]): string[] =>
  list.map((e) => `${e.featureKey}:${e.tier}`).sort();

function active(items: SubscriptionItem[]): Subscription {
  return new SubscriptionBuilder().withStatus('ACTIVE').withItems(items).build();
}

describe('Subscription.applySelectionFrom (UC-136)', () => {
  describe('a trial: the default rows all start at the trial end', () => {
    const trialRows = (): SubscriptionItem[] => [
      row('HOTSITE', D),
      row('BOOKING', D),
      row('LOYALTY', D),
    ];
    const trial = (items: SubscriptionItem[]): Subscription =>
      new SubscriptionBuilder().withStatus('TRIALING').withTrialEndsAt(D).withItems(items).build();

    it('first invoice unpaid: a removed feature loses its row, the kept rows are the same rows', () => {
      const items = trialRows();
      const subscription = trial(items);

      const delta = subscription.applySelectionFrom(
        D,
        [entry('HOTSITE'), entry('BOOKING')],
        'manager-1',
      );

      expect(keys(delta.removed)).toEqual(['LOYALTY:STANDARD']);
      expect(delta.added).toEqual([]);
      expect(subscription.items.map((i) => i.id).sort()).toEqual([items[0].id, items[1].id].sort());
      expect(subscription.itemsDirty).toBe(true);
    });

    it('first invoice already paid: the change starts the following period and the paid period keeps its rows', () => {
      const subscription = trial(trialRows());

      subscription.applySelectionFrom(D2, [entry('HOTSITE'), entry('BOOKING')], 'manager-1');

      const loyalty = subscription.items.find((i) => i.featureKey === 'LOYALTY');
      expect(loyalty?.isActiveAt(D)).toBe(true); // the paid first period still has Loyalty
      expect(loyalty?.endsAt).toEqual(D2);
      expect(keys(subscription.selection)).toEqual(['BOOKING:STANDARD', 'HOTSITE:STANDARD']);
    });
  });

  it('an active tenant whose next period is paid keeps a row scheduled earlier that starts before the new date', () => {
    const basic = row('CHATBOT', LONG_AGO, D, 'BASIC');
    const plus = row('CHATBOT', D, null, 'PLUS');
    const subscription = active([row('HOTSITE', LONG_AGO), basic, plus]);

    subscription.applySelectionFrom(D2, [entry('HOTSITE')], 'manager-1');

    const chatbot = subscription.items.filter((i) => i.featureKey === 'CHATBOT');
    expect(chatbot.map((i) => i.id).sort()).toEqual([basic.id, plus.id].sort());
    expect(chatbot.find((i) => i.id === plus.id)?.endsAt).toEqual(D2);
    expect(chatbot.find((i) => i.id === basic.id)?.endsAt).toEqual(D);
  });

  it('saving the same selection twice changes nothing the second time', () => {
    const subscription = active([row('HOTSITE', LONG_AGO), row('LOYALTY', LONG_AGO)]);
    subscription.applySelectionFrom(D, [entry('HOTSITE')], 'manager-1');
    const idsAfterFirst = subscription.items.map((i) => `${i.id}|${i.endsAt?.toISOString()}`);

    const second = subscription.applySelectionFrom(D, [entry('HOTSITE')], 'manager-1');

    expect(second).toEqual({ added: [], removed: [] });
    expect(subscription.items.map((i) => `${i.id}|${i.endsAt?.toISOString()}`)).toEqual(
      idsAfterFirst,
    );
  });

  it('a tier change ends the old tier at the date and starts the new one there (one removed, one added)', () => {
    const subscription = active([
      row('HOTSITE', LONG_AGO),
      row('CHATBOT', LONG_AGO, null, 'BASIC'),
    ]);

    const delta = subscription.applySelectionFrom(
      D,
      [entry('HOTSITE'), entry('CHATBOT', 'PLUS')],
      'manager-1',
    );

    expect(keys(delta.removed)).toEqual(['CHATBOT:BASIC']);
    expect(keys(delta.added)).toEqual(['CHATBOT:PLUS']);
    expect(keys(subscription.entitledAt(new Date('2026-11-15T12:00:00Z')))).toEqual([
      'CHATBOT:BASIC',
      'HOTSITE:STANDARD',
    ]);
    expect(keys(subscription.entitledAt(new Date('2026-12-02T12:00:00Z')))).toEqual([
      'CHATBOT:PLUS',
      'HOTSITE:STANDARD',
    ]);
  });

  it('a removal withdrawn in the same period leaves touching windows and no overlap', () => {
    const subscription = active([row('HOTSITE', LONG_AGO), row('BOOKING', LONG_AGO)]);
    subscription.applySelectionFrom(D, [entry('HOTSITE')], 'manager-1');

    const delta = subscription.applySelectionFrom(
      D,
      [entry('HOTSITE'), entry('BOOKING')],
      'manager-1',
    );

    expect(keys(delta.added)).toEqual(['BOOKING:STANDARD']);
    const booking = subscription.items.filter((i) => i.featureKey === 'BOOKING');
    expect(booking).toHaveLength(2); // [LONG_AGO, D) and [D, ∞)
    expect(subscription.entitlementEndsAt('BOOKING', new Date('2026-11-15T12:00:00Z'))).toBeNull();
  });

  it('a removal scheduled later than the new date is withdrawn by re-opening its row', () => {
    const booking = row('BOOKING', LONG_AGO, D2);
    const subscription = active([row('HOTSITE', LONG_AGO), booking]);

    subscription.applySelectionFrom(D, [entry('HOTSITE'), entry('BOOKING')], 'manager-1');

    expect(subscription.items.find((i) => i.id === booking.id)?.endsAt).toBeNull();
  });

  it('while suspended for payment the selection applies from the save moment and nothing is entitled', () => {
    const saveMoment = new Date('2026-11-20T12:00:00Z');
    const futureScheduled = row('LOYALTY', D);
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date('2026-11-10T12:00:00Z'))
      .withItems([row('HOTSITE', LONG_AGO), row('BOOKING', LONG_AGO), futureScheduled])
      .build();

    subscription.applySelectionFrom(saveMoment, [entry('HOTSITE')], 'manager-1');

    expect(keys(subscription.selection)).toEqual(['HOTSITE:STANDARD']);
    expect(subscription.items.find((i) => i.id === futureScheduled.id)).toBeUndefined();
    expect(subscription.entitledAt(saveMoment)).toEqual([]);
  });

  describe('refusals', () => {
    it.each<[string, () => Subscription, PlanChangeNotAllowedReason]>([
      [
        'exempt',
        () => new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build(),
        'EXEMPT',
      ],
      [
        'an operator suspension',
        () => new SubscriptionBuilder().withSuspension('OPERATOR', LONG_AGO).build(),
        'OPERATOR_SUSPENDED',
      ],
      ['past due', () => new SubscriptionBuilder().withStatus('PAST_DUE').build(), 'PAST_DUE'],
      [
        'a scheduled cancel',
        () => new SubscriptionBuilder().withStatus('ACTIVE').withCancelAt(D).build(),
        'CANCEL_SCHEDULED',
      ],
    ])('%s is read-only', (_label, build, reason) => {
      const subscription = build();

      expect(() => subscription.applySelectionFrom(D, [entry('HOTSITE')], 'm')).toThrow(
        new PlanChangeNotAllowedError(reason),
      );
    });

    it('an invalid selection is refused and leaves the rows as they were', () => {
      const subscription = active([row('HOTSITE', LONG_AGO)]);

      expect(() => subscription.applySelectionFrom(D, [], 'm')).toThrow(PlanEmptyError);
      expect(() => subscription.applySelectionFrom(D, [entry('LOYALTY')], 'm')).toThrow(
        FeatureDependencyUnmetError,
      );
      expect(subscription.itemsDirty).toBe(false);
    });
  });
});

describe('Subscription.confirmPlan (UC-136 A13)', () => {
  it('sets plan_confirmed_at on a trial, once', () => {
    const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();
    const now = new Date('2026-11-20T12:00:00Z');

    subscription.confirmPlan(now);

    expect(subscription.planConfirmedAt).toEqual(now);
    expect(() => subscription.confirmPlan(now)).toThrow(PlanAlreadyConfirmedError);
  });

  it.each(['ACTIVE', 'PAST_DUE'] as const)('is refused on a %s subscription', (status) => {
    const subscription = new SubscriptionBuilder().withStatus(status).build();

    expect(() => subscription.confirmPlan(new Date())).toThrow(PlanChangeNotAllowedError);
  });

  it('is refused on an exempt subscription', () => {
    const subscription = new SubscriptionBuilder().withStatus('TRIALING').withExempt(true).build();

    expect(() => subscription.confirmPlan(new Date())).toThrow(PlanChangeNotAllowedError);
  });
});
