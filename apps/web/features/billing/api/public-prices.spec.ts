import MockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it } from 'vitest';
import { bffClient } from '@/shared/lib/api/bff-client';
import { getPublicPrices } from './public-prices';

const mock = new MockAdapter(bffClient);

afterEach(() => {
  mock.reset();
});

const offered = {
  countryCode: 'BR',
  currency: 'BRL',
  taxBehavior: 'INCLUSIVE' as const,
  items: [{ featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const, amountMinor: 4900 }],
};

describe('getPublicPrices', () => {
  it('reads the list for the country given', async () => {
    mock.onGet('/public/billing/prices').reply(200, offered);

    await expect(getPublicPrices('BR')).resolves.toEqual(offered);
    expect(mock.history.get[0]?.params).toEqual({ country: 'BR' });
  });
});
