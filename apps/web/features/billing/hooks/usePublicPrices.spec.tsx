// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPricesOfferedResponse } from '@ikaro/types';
import { makeTestQueryClient } from '@/test-utils';
import { usePublicPrices } from './usePublicPrices';

const getPublicPrices = vi.hoisted(() => vi.fn());
vi.mock('../api/public-prices', () => ({ getPublicPrices }));

const offered: PublicPricesOfferedResponse = {
  countryCode: 'BR',
  currency: 'BRL',
  taxBehavior: 'INCLUSIVE',
  items: [{ featureKey: 'HOTSITE', tier: 'STANDARD', amountMinor: 4900 }],
};

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return React.createElement(QueryClientProvider, { client: makeTestQueryClient() }, children);
}

beforeEach(() => {
  getPublicPrices.mockReset();
});

describe('usePublicPrices', () => {
  it('is ok at once, with no request, when the server already read the list', () => {
    const { result } = renderHook(() => usePublicPrices('BR', offered), { wrapper });

    expect(result.current).toEqual({ status: 'ok', prices: offered });
    expect(getPublicPrices).not.toHaveBeenCalled();
  });

  it('loads from the browser when the server read failed, then is ok', async () => {
    getPublicPrices.mockResolvedValue(offered);

    const { result } = renderHook(() => usePublicPrices('BR', null), { wrapper });
    expect(result.current.status).toBe('loading');

    await waitFor(() => expect(result.current).toEqual({ status: 'ok', prices: offered }));
    expect(getPublicPrices).toHaveBeenCalledWith('BR');
  });

  it('is an error, with a retry, when the read fails', async () => {
    getPublicPrices.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(offered);

    const { result } = renderHook(() => usePublicPrices('BR', null), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    if (result.current.status === 'error') result.current.retry();

    await waitFor(() => expect(result.current.status).toBe('ok'));
    expect(getPublicPrices).toHaveBeenCalledTimes(2);
  });

  it('is an error when the country is not offered, so the page shows the 02d notice', async () => {
    getPublicPrices.mockResolvedValue({ items: [] });

    const { result } = renderHook(() => usePublicPrices('BR', null), { wrapper });

    await waitFor(() => expect(result.current.status).toBe('error'));
  });
});
