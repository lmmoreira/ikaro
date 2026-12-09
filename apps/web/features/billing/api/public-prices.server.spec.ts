import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const bffPublicFetch = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/shared/lib/api/bff-server', () => ({ bffPublicFetch }));

import { fetchPublicPrices } from './public-prices.server';

const offered = {
  countryCode: 'BR',
  currency: 'BRL',
  taxBehavior: 'INCLUSIVE',
  items: [{ featureKey: 'HOTSITE', tier: 'STANDARD', amountMinor: 4900 }],
};

describe('public-prices.server import graph', () => {
  it('does not import the bffClient module, which is client-only and breaks a Server Component', () => {
    // vitest aliases `client-only` to a mock, so a violation only shows in `next build`.
    const source = readFileSync(new URL('./public-prices.server.ts', import.meta.url), 'utf8');

    expect(source).not.toMatch(/from '\.\/public-prices'/);
    expect(source).not.toMatch(/bff-client/);
  });
});

describe('fetchPublicPrices', () => {
  beforeEach(() => {
    bffPublicFetch.mockReset();
  });

  it('reads the country list with a five-minute revalidation window', async () => {
    bffPublicFetch.mockResolvedValue(new Response(JSON.stringify(offered)));

    await expect(fetchPublicPrices('BR')).resolves.toEqual(offered);

    expect(bffPublicFetch).toHaveBeenCalledWith('/public/billing/prices?country=BR', {
      next: { revalidate: 300 },
    });
  });

  it('returns null for a country that is not offered', async () => {
    bffPublicFetch.mockResolvedValue(new Response(JSON.stringify({ items: [] })));

    await expect(fetchPublicPrices('US')).resolves.toBeNull();
  });

  it('returns null on a non-ok answer instead of failing the page', async () => {
    bffPublicFetch.mockResolvedValue(new Response('{}', { status: 502 }));

    await expect(fetchPublicPrices('BR')).resolves.toBeNull();
  });

  it('returns null when the read throws', async () => {
    bffPublicFetch.mockRejectedValue(new Error('network'));

    await expect(fetchPublicPrices('BR')).resolves.toBeNull();
  });
});
