// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { makeBillingQueryClient } from '../test/billing-query-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBillingCharge } from '../test/billing-test-data';
import { BILLING_CHARGES_PAGE_SIZE, useBillingCharges } from './useBillingCharges';

const getBillingCharges = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingCharges }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

function wrapper({ children }: { readonly children: React.ReactNode }) {
  const client = makeBillingQueryClient();
  return React.createElement(QueryClientProvider, { client }, children);
}

function page(offset: number) {
  return {
    items: [makeBillingCharge()],
    pagination: { limit: 5, offset, total: 8, hasMore: offset === 0 },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getBillingCharges.mockImplementation(({ offset }: { offset: number }) =>
    Promise.resolve(page(offset)),
  );
});

describe('useBillingCharges', () => {
  // The production client is stale after 30 s; the hook overrides it (UC-113 A3).
  it('reads a page again even when it was stored a moment ago', async () => {
    const client = makeBillingQueryClient();
    client.setQueryData(['billing', 'charges', 't-1', { limit: 5, offset: 0 }], page(0));
    const wrapperOf = ({ children }: { readonly children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    renderHook(() => useBillingCharges(1, true), { wrapper: wrapperOf });

    await waitFor(() => expect(getBillingCharges).toHaveBeenCalledOnce());
  });

  it('has a page size of 5', () => {
    expect(BILLING_CHARGES_PAGE_SIZE).toBe(5);
  });

  it('does not fetch until the tab has been opened', () => {
    renderHook(() => useBillingCharges(1, false), { wrapper });

    expect(getBillingCharges).not.toHaveBeenCalled();
  });

  it.each([
    [1, 0],
    [2, 5],
    [3, 10],
  ])('reads page %i at offset %i', async (pageNumber, offset) => {
    const { result } = renderHook(() => useBillingCharges(pageNumber, true), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getBillingCharges).toHaveBeenCalledWith({ limit: 5, offset });
  });

  it('keeps the previous page on screen while the next one loads', async () => {
    const { result, rerender } = renderHook(
      ({ current }: { current: number }) => useBillingCharges(current, true),
      { wrapper, initialProps: { current: 1 } },
    );
    await waitFor(() => expect(result.current.data?.pagination.offset).toBe(0));

    rerender({ current: 2 });

    expect(result.current.data?.pagination.offset).toBe(0);
    await waitFor(() => expect(result.current.data?.pagination.offset).toBe(5));
  });
});
