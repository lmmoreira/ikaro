import type { FeatureKey } from '@ikaro/validation';
import { SubscriptionItemBuilder } from '../../../test/builders/billing';
import { SubscriptionInvariantError } from './errors/billing-domain.error';
import type { FeatureTier } from './feature-price.aggregate';
import type { SelectionEntry } from './plan-selection';
import type { SubscriptionItem } from './subscription-item';
import {
  applySelectionTimeline,
  assertNoOverlap,
  diffSelections,
  openSelection,
  sameSelection,
  selectionActiveAt,
} from './subscription-timeline';

const T0 = new Date('2026-01-01T03:00:00Z');
const FROM = new Date('2026-12-01T03:00:00Z');
const LATER = new Date('2027-01-01T03:00:00Z');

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
const window = (item: SubscriptionItem): string =>
  `${item.featureKey}:${item.tier}:${item.startsAt.toISOString()}→${item.endsAt?.toISOString() ?? '∞'}`;

describe('subscription-timeline (the pure rule behind every plan change)', () => {
  describe('applySelectionTimeline', () => {
    it('keeps the covering row of a feature that stays, with the same instance', () => {
      const hotsite = row('HOTSITE', T0);

      const result = applySelectionTimeline([hotsite], FROM, [entry('HOTSITE')], 'm');

      expect(result.changed).toBe(false);
      expect(result.items).toEqual([hotsite]);
    });

    it('ends a covering row whose feature leaves, and never touches a row that ended before the date', () => {
      const history = row('BOOKING', T0, new Date('2026-06-01T03:00:00Z'));
      const current = row('BOOKING', new Date('2026-06-01T03:00:00Z'));

      const result = applySelectionTimeline([history, current], FROM, [entry('HOTSITE')], 'm');

      expect(result.changed).toBe(true);
      expect(result.items.filter((i) => i.featureKey === 'BOOKING').map(window)).toEqual([
        window(history),
        window(current.endedAt(FROM)),
      ]);
    });

    it('a covering row with another tier ends at the date and the new tier starts there', () => {
      const basic = row('CHATBOT', T0, null, 'BASIC');

      const result = applySelectionTimeline([basic], FROM, [entry('CHATBOT', 'PLUS')], 'mgr');

      const [ended, started] = result.items;
      expect(ended.endsAt).toEqual(FROM);
      expect(started).toMatchObject({
        tier: 'PLUS',
        startsAt: FROM,
        endsAt: null,
        createdBy: 'mgr',
      });
    });

    it('keeps a single open-ended row that already starts at the date with the right tier (no churn), and rebuilds anything else scheduled', () => {
      const exact = row('HOTSITE', FROM);
      const scheduledOther = row('BOOKING', new Date('2026-12-15T03:00:00Z'));

      const result = applySelectionTimeline(
        [exact, scheduledOther],
        FROM,
        [entry('HOTSITE'), entry('BOOKING')],
        'm',
      );

      expect(result.items.find((i) => i.id === exact.id)).toBe(exact);
      expect(result.items.find((i) => i.id === scheduledOther.id)).toBeUndefined();
      expect(result.items.filter((i) => i.featureKey === 'BOOKING')).toHaveLength(1);
      expect(result.items.find((i) => i.featureKey === 'BOOKING')?.startsAt).toEqual(FROM);
    });

    it('re-opens a covering row that was set to end later when the same tier is selected again', () => {
      const ending = row('BOOKING', T0, LATER);

      const result = applySelectionTimeline([ending], FROM, [entry('BOOKING')], 'm');

      expect(result.items).toHaveLength(1);
      expect(result.items[0].id).toBe(ending.id);
      expect(result.items[0].endsAt).toBeNull();
    });

    it('is idempotent: the output applied again at the same instant changes nothing', () => {
      const first = applySelectionTimeline(
        [row('HOTSITE', T0), row('BOOKING', T0), row('CHATBOT', T0, null, 'BASIC')],
        FROM,
        [entry('HOTSITE'), entry('CHATBOT', 'PLUS')],
        'm',
      );

      const second = applySelectionTimeline(
        first.items,
        FROM,
        [entry('HOTSITE'), entry('CHATBOT', 'PLUS')],
        'm',
      );

      expect(second.changed).toBe(false);
      expect(second.items.map(window)).toEqual(first.items.map(window));
    });
  });

  describe('selection helpers', () => {
    it('openSelection is the rows with no end date', () => {
      const items = [row('HOTSITE', T0), row('BOOKING', T0, FROM)];

      expect(openSelection(items)).toEqual([entry('HOTSITE')]);
    });

    it('selectionActiveAt reads the half-open windows', () => {
      const items = [row('HOTSITE', T0), row('BOOKING', T0, FROM)];

      expect(
        selectionActiveAt(items, new Date(FROM.getTime() - 1)).map((e) => e.featureKey),
      ).toEqual(['HOTSITE', 'BOOKING']);
      expect(selectionActiveAt(items, FROM).map((e) => e.featureKey)).toEqual(['HOTSITE']);
    });

    it('diffSelections reports a tier change as one removed and one added entry', () => {
      const delta = diffSelections(
        [entry('HOTSITE'), entry('CHATBOT', 'BASIC')],
        [entry('HOTSITE'), entry('CHATBOT', 'PLUS')],
      );

      expect(delta).toEqual({
        added: [entry('CHATBOT', 'PLUS')],
        removed: [entry('CHATBOT', 'BASIC')],
      });
    });

    it('sameSelection ignores order', () => {
      expect(
        sameSelection([entry('HOTSITE'), entry('BOOKING')], [entry('BOOKING'), entry('HOTSITE')]),
      ).toBe(true);
      expect(sameSelection([entry('HOTSITE')], [entry('HOTSITE'), entry('BOOKING')])).toBe(false);
    });
  });

  describe('assertNoOverlap', () => {
    it('accepts touching windows and different features', () => {
      expect(() =>
        assertNoOverlap([row('BOOKING', T0, FROM), row('BOOKING', FROM), row('HOTSITE', T0)]),
      ).not.toThrow();
    });

    it('rejects two windows of one feature that overlap', () => {
      expect(() => assertNoOverlap([row('BOOKING', T0), row('BOOKING', FROM)])).toThrow(
        SubscriptionInvariantError,
      );
    });
  });

  describe('rows that start at or after the date', () => {
    it('a bounded row at the date is replaced by an open-ended one (the plan from the date on has no end)', () => {
      const bounded = row('HOTSITE', FROM, LATER);

      const result = applySelectionTimeline([bounded], FROM, [entry('HOTSITE')], 'm');

      expect(result.changed).toBe(true);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].id).not.toBe(bounded.id);
      expect(result.items[0]).toMatchObject({ startsAt: FROM, endsAt: null });
    });

    it('a row of another tier at the date is replaced by the selected tier', () => {
      const plus = row('CHATBOT', FROM, null, 'PLUS');

      const result = applySelectionTimeline([plus], FROM, [entry('CHATBOT', 'BASIC')], 'm');

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ tier: 'BASIC', startsAt: FROM, endsAt: null });
    });

    it('two later rows of one feature collapse into one open-ended row', () => {
      const first = row('HOTSITE', FROM, LATER);
      const second = row('HOTSITE', LATER);

      const result = applySelectionTimeline([first, second], FROM, [entry('HOTSITE')], 'm');

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ startsAt: FROM, endsAt: null });
      expect(result.items[0].id).not.toBe(first.id);
      expect(result.items[0].id).not.toBe(second.id);
    });
  });
});
