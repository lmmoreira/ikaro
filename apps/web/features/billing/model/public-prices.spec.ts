import { describe, expect, it } from 'vitest';
import { toOfferedPrices } from './public-prices';

const offered = {
  countryCode: 'BR',
  currency: 'BRL',
  taxBehavior: 'INCLUSIVE' as const,
  items: [{ featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const, amountMinor: 4900 }],
};

describe('toOfferedPrices', () => {
  it('returns an offered list as is', () => {
    expect(toOfferedPrices(offered)).toBe(offered);
  });

  it('reads a country that is not offered as no prices', () => {
    expect(toOfferedPrices({ items: [] })).toBeNull();
  });

  it('reads an offered country with an empty list as no prices', () => {
    expect(toOfferedPrices({ ...offered, items: [] })).toBeNull();
  });
});
