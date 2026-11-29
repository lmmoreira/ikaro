import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { FeaturePriceBuilder, FeaturePriceVersionBuilder } from '../../../../test/builders/billing';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { chargePriceKey } from '../../domain/charge-price-key';
import { FeaturePriceNotFoundError } from '../../domain/errors/billing-domain.error';
import { resolvePeriodStartPrices } from './period-start-prices.helper';

const BR = CountryCode.create('BR');

describe('resolvePeriodStartPrices', () => {
  let prices: InMemoryFeaturePriceRepository;

  beforeEach(() => {
    prices = new InMemoryFeaturePriceRepository();
    prices.seed(
      new FeaturePriceBuilder()
        .withFeatureKey('HOTSITE')
        .withVersions([
          new FeaturePriceVersionBuilder()
            .withAmountMinor(4900)
            .withEffectiveFrom('2026-01-01')
            .build(),
          new FeaturePriceVersionBuilder()
            .withAmountMinor(5900)
            .withEffectiveFrom('2026-05-01')
            .build(),
        ])
        .build(),
    );
  });

  it('keys each unit price by feature and tier, from the version in force on the period start', async () => {
    const early = await resolvePeriodStartPrices(
      prices,
      BR,
      [{ featureKey: 'HOTSITE', tier: 'STANDARD' }],
      CalendarDate.create('2026-04-01'),
    );
    const late = await resolvePeriodStartPrices(
      prices,
      BR,
      [{ featureKey: 'HOTSITE', tier: 'STANDARD' }],
      CalendarDate.create('2026-05-01'),
    );

    expect(early.get(chargePriceKey('HOTSITE', 'STANDARD'))?.amountMinor).toBe(4900);
    expect(late.get(chargePriceKey('HOTSITE', 'STANDARD'))?.amountMinor).toBe(5900);
  });

  it('throws FeaturePriceNotFoundError for an item with no price, never a zero', async () => {
    await expect(
      resolvePeriodStartPrices(
        prices,
        BR,
        [{ featureKey: 'LOYALTY', tier: 'STANDARD' }],
        CalendarDate.create('2026-04-01'),
      ),
    ).rejects.toBeInstanceOf(FeaturePriceNotFoundError);
  });
});
