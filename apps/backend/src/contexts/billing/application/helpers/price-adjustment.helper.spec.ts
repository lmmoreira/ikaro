import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { FeaturePriceBuilder, FeaturePriceVersionBuilder } from '../../../../test/builders/billing';
import { MinorAmountValidationError } from '../../domain/errors/billing-domain.error';
import {
  PriceCycleNotAvailableError,
  PriceNoticeTooShortError,
  PriceUnchangedError,
} from '../../domain/errors/feature-price-change.errors';
import { MinorAmount } from '../../domain/value-objects/minor-amount.vo';
import {
  adjustAmountMinor,
  type AdjustmentRequest,
  assertCyclesAvailable,
  assertNotice,
  assertSomethingChanges,
  buildAdjustmentPlan,
  DECREASE_MIN_NOTICE_DAYS,
  INCREASE_MIN_NOTICE_DAYS,
  requiredNoticeDays,
} from './price-adjustment.helper';

const TODAY = CalendarDate.create('2026-12-11');

const request = (overrides: Partial<AdjustmentRequest> = {}): AdjustmentRequest => ({
  countryCode: 'BR',
  percent: 10,
  roundToMinor: 1,
  effectiveFrom: '2027-02-01',
  cycles: ['MONTHLY'],
  exclude: [],
  ...overrides,
});

const priceAt = (amountMinor: number, build: (b: FeaturePriceBuilder) => FeaturePriceBuilder) =>
  build(new FeaturePriceBuilder()).withVersions([
    new FeaturePriceVersionBuilder()
      .withAmountMinor(amountMinor)
      .withEffectiveFrom('2026-01-01')
      .build(),
  ]);

describe('adjustAmountMinor', () => {
  it.each([
    [4900, 10, 1, 5390],
    [4900, 10, 100, 5400],
    [4900, -10, 1, 4410],
    [4900, 10, 50, 5400],
    [1990, 10, 1, 2189],
    [1999, 0.01, 1, 1999],
    [1999, 0.03, 1, 2000],
    [5, 10, 1, 6],
    [100, 100, 1, 200],
  ])('%d at %d%% rounded to %d is %d', (amount, percent, roundTo, expected) => {
    expect(adjustAmountMinor(amount, percent, roundTo)).toBe(expected);
  });

  it('rounds exactly half up, never to even', () => {
    // 1005 * 1.005 = 1010.025 -> 1010; 1010 * 1.005 = 1015.05 -> 1015; 100 * 1.005 = 100.5 -> 101
    expect(adjustAmountMinor(100, 0.5, 1)).toBe(101);
    expect(adjustAmountMinor(300, 0.5, 1)).toBe(302);
  });

  it('stays exact where a float product would lose a centavo', () => {
    // 9007199254740000 * 0.9999 = 9006298534814526 exactly; the float product rounds to ...527.
    expect(adjustAmountMinor(9_007_199_254_740_000, -0.01, 1)).toBe(9_006_298_534_814_526);
  });

  it('refuses a result beyond the safe integer range', () => {
    expect(() => adjustAmountMinor(9_007_199_254_740_000, 100, 1)).toThrow(
      MinorAmountValidationError,
    );
  });

  it('refuses an amount that rounds to zero', () => {
    expect(() => adjustAmountMinor(1, -80, 100)).toThrow(MinorAmountValidationError);
  });
});

describe('requiredNoticeDays and assertNotice', () => {
  const change = (oldMinor: number, newMinor: number) => ({
    oldAmount: MinorAmount.create(oldMinor, 'BRL'),
    newAmount: MinorAmount.create(newMinor, 'BRL'),
  });

  it('asks 40 days when any price goes up, and a future date when all go down', () => {
    expect(INCREASE_MIN_NOTICE_DAYS).toBe(40);
    expect(requiredNoticeDays([change(1000, 1100)])).toBe(40);
    expect(requiredNoticeDays([change(1000, 900), change(500, 600)])).toBe(40);
    expect(requiredNoticeDays([change(1000, 900)])).toBe(DECREASE_MIN_NOTICE_DAYS);
  });

  it('accepts exactly the minimum and refuses one day less, carrying the minimum', () => {
    expect(() => assertNotice(TODAY, CalendarDate.create('2027-01-20'), 40)).not.toThrow();
    const refusal = () => assertNotice(TODAY, CalendarDate.create('2027-01-19'), 40);
    expect(refusal).toThrow(PriceNoticeTooShortError);
    try {
      refusal();
    } catch (error) {
      expect((error as PriceNoticeTooShortError).minNoticeDays).toBe(40);
    }
  });

  it('refuses a decrease dated today but accepts tomorrow', () => {
    expect(() => assertNotice(TODAY, TODAY, DECREASE_MIN_NOTICE_DAYS)).toThrow(
      PriceNoticeTooShortError,
    );
    expect(() =>
      assertNotice(TODAY, CalendarDate.create('2026-12-12'), DECREASE_MIN_NOTICE_DAYS),
    ).not.toThrow();
  });
});

describe('assertCyclesAvailable', () => {
  it('accepts MONTHLY and refuses ANNUAL', () => {
    expect(() => assertCyclesAvailable(['MONTHLY'])).not.toThrow();
    expect(() => assertCyclesAvailable(['MONTHLY', 'ANNUAL'])).toThrow(PriceCycleNotAvailableError);
  });
});

describe('buildAdjustmentPlan', () => {
  it('prices every selectable price in force, in id order', () => {
    const hotsite = priceAt(4900, (b) => b.withId('b-hotsite').withFeatureKey('HOTSITE'));
    const booking = priceAt(9900, (b) => b.withId('a-booking').withFeatureKey('BOOKING'));

    const plan = buildAdjustmentPlan([hotsite.build(), booking.build()], [], request(), TODAY);

    expect(plan.changes.map((c) => [c.price.featureKey, c.newAmount.amountMinor])).toEqual([
      ['BOOKING', 10890],
      ['HOTSITE', 5390],
    ]);
    expect(plan.unchanged).toEqual([]);
  });

  it('leaves out a price that rounds to its current amount and lists it as unchanged', () => {
    const cheap = priceAt(1999, (b) => b.withId('a').withFeatureKey('LEAD_FORM'));
    const dear = priceAt(4900, (b) => b.withId('b').withFeatureKey('HOTSITE'));

    const plan = buildAdjustmentPlan(
      [cheap.build(), dear.build()],
      [],
      request({ percent: 0.01 }),
      TODAY,
    );

    expect(plan.unchanged.map((u) => [u.price.featureKey, u.amount.amountMinor])).toEqual([
      ['LEAD_FORM', 1999],
      ['HOTSITE', 4900],
    ]);
    expect(plan.changes).toEqual([]);
    expect(() => assertSomethingChanges(plan.changes)).toThrow(PriceUnchangedError);
  });

  it('skips a price with no version in force yet, an excluded one and a cycle not asked for', () => {
    const future = new FeaturePriceBuilder()
      .withId('f')
      .withFeatureKey('LOYALTY')
      .withVersions([new FeaturePriceVersionBuilder().withEffectiveFrom('2027-06-01').build()]);
    const excluded = priceAt(4900, (b) => b.withId('e').withFeatureKey('HOTSITE'));
    const kept = priceAt(4900, (b) => b.withId('k').withFeatureKey('BOOKING'));

    const plan = buildAdjustmentPlan(
      [future.build(), excluded.build(), kept.build()],
      [],
      request({ exclude: [{ featureKey: 'HOTSITE', tier: 'STANDARD' }] }),
      TODAY,
    );

    expect(plan.changes.map((c) => c.price.featureKey)).toEqual(['BOOKING']);
    expect(
      buildAdjustmentPlan([kept.build()], [], request({ cycles: ['ANNUAL'] }), TODAY).changes,
    ).toEqual([]);
  });

  it('keeps a hidden price only while a subscription still holds it', () => {
    const hidden = priceAt(4900, (b) =>
      b.withId('h').withFeatureKey('HOTSITE').withSelectable(false),
    );
    const used = [{ featureKey: 'HOTSITE', tier: 'STANDARD' }];

    expect(buildAdjustmentPlan([hidden.build()], [], request(), TODAY).changes).toHaveLength(0);
    expect(buildAdjustmentPlan([hidden.build()], used, request(), TODAY).changes).toHaveLength(1);
  });

  describe('previewHash', () => {
    const prices = () => [
      priceAt(4900, (b) => b.withId('a').withFeatureKey('HOTSITE')).build(),
      priceAt(9900, (b) => b.withId('b').withFeatureKey('BOOKING')).build(),
    ];

    it('is stable for the same prices and request, whatever the input order or key order', () => {
      const [first, second] = prices();
      const forward = buildAdjustmentPlan([first!, second!], [], request(), TODAY).previewHash;
      const backward = buildAdjustmentPlan([second!, first!], [], request(), TODAY).previewHash;
      const exclusions = [
        { featureKey: 'LOYALTY' as const, tier: 'STANDARD' as const },
        { featureKey: 'LEAD_FORM' as const, tier: 'STANDARD' as const },
      ];
      const asGiven = buildAdjustmentPlan(
        [first!, second!],
        [],
        request({ exclude: exclusions }),
        TODAY,
      ).previewHash;
      const reordered = buildAdjustmentPlan(
        [first!, second!],
        [],
        request({ exclude: [...exclusions].reverse() }),
        TODAY,
      ).previewHash;

      expect(forward).toMatch(/^[0-9a-f]{64}$/);
      expect(backward).toBe(forward);
      expect(reordered).toBe(asGiven);
    });

    it.each([
      ['the percent', { percent: 11 }],
      ['the rounding', { roundToMinor: 100 }],
      ['the effective date', { effectiveFrom: '2027-03-01' }],
      [
        'the exclusions',
        { exclude: [{ featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const }] },
      ],
    ])('changes when %s changes', (_label, override) => {
      const base = buildAdjustmentPlan(prices(), [], request(), TODAY).previewHash;

      expect(buildAdjustmentPlan(prices(), [], request(override), TODAY).previewHash).not.toBe(
        base,
      );
    });

    it('changes when an amount, the selected set or a pending version moves', () => {
      const base = buildAdjustmentPlan(prices(), [], request(), TODAY).previewHash;
      const moved = [
        priceAt(5000, (b) => b.withId('a').withFeatureKey('HOTSITE')).build(),
        prices()[1]!,
      ];
      const withPending = priceAt(4900, (b) => b.withId('a').withFeatureKey('HOTSITE')).build();
      withPending.addVersion(
        new FeaturePriceVersionBuilder()
          .withEffectiveFrom('2027-05-01')
          .withAmountMinor(5100)
          .build(),
      );

      expect(buildAdjustmentPlan(moved, [], request(), TODAY).previewHash).not.toBe(base);
      expect(buildAdjustmentPlan([prices()[0]!], [], request(), TODAY).previewHash).not.toBe(base);
      expect(
        buildAdjustmentPlan([withPending, prices()[1]!], [], request(), TODAY).previewHash,
      ).not.toBe(base);
    });
  });
});
