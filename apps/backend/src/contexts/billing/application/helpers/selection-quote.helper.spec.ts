import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import {
  FeaturePriceBuilder,
  FeaturePriceVersionBuilder,
  SubscriptionBuilder,
} from '../../../../test/builders/billing';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { NoPriceForCountryError } from '../../domain/errors/billing-domain.error';
import { quoteSelection } from './selection-quote.helper';

const ON = CalendarDate.create('2026-04-01');
const none: ReadonlySet<never> = new Set();

function price(featureKey: 'HOTSITE' | 'BOOKING', amountMinor: number, selectable = true) {
  return new FeaturePriceBuilder()
    .withFeatureKey(featureKey)
    .withSelectable(selectable)
    .withVersions([
      new FeaturePriceVersionBuilder()
        .withAmountMinor(amountMinor)
        .withEffectiveFrom('2026-01-01')
        .build(),
    ])
    .build();
}

describe('quoteSelection (the one rule a preview and a save share)', () => {
  const subscription = new SubscriptionBuilder().withCountryCode('BR').withCurrency('BRL').build();
  let prices: InMemoryFeaturePriceRepository;

  beforeEach(() => {
    prices = new InMemoryFeaturePriceRepository();
    prices.seed(price('HOTSITE', 4900));
  });

  it('sums the version in force on the date for every item', async () => {
    prices.seed(price('BOOKING', 3900));

    await expect(
      quoteSelection(
        prices,
        subscription,
        [
          { featureKey: 'HOTSITE', tier: 'STANDARD' },
          { featureKey: 'BOOKING', tier: 'STANDARD' },
        ],
        none,
        ON,
      ),
    ).resolves.toBe(8800);
  });

  it('refuses a newly picked tier whose price is hidden, but still prices one the tenant already holds', async () => {
    prices.seed(price('BOOKING', 3900, false));
    const items = [
      { featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const },
      { featureKey: 'BOOKING' as const, tier: 'STANDARD' as const },
    ];

    await expect(
      quoteSelection(prices, subscription, items, new Set(['BOOKING']), ON),
    ).rejects.toBeInstanceOf(NoPriceForCountryError);
    await expect(quoteSelection(prices, subscription, items, none, ON)).resolves.toBe(8800);
  });

  it('never answers a missing price with a zero', async () => {
    await expect(
      quoteSelection(prices, subscription, [{ featureKey: 'BOOKING', tier: 'STANDARD' }], none, ON),
    ).rejects.toBeInstanceOf(NoPriceForCountryError);
  });
});
