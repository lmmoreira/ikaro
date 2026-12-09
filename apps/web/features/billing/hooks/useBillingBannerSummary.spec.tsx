// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test-utils';
import { makeBillingSummary } from '../test/billing-test-data';
import { BANNER_STALE_MS, useBillingBannerSummary } from './useBillingBannerSummary';
import { billingSummaryKey, invalidateBillingReads } from './useBillingSummary';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingSummary }));

const useTenant = vi.hoisted(() => vi.fn());
vi.mock('@/providers/tenant-provider', () => ({ useTenant }));

function setup() {
  const client = makeTestQueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}

beforeEach(() => {
  vi.clearAllMocks();
  useTenant.mockReturnValue({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' });
  getBillingSummary.mockResolvedValue(makeBillingSummary());
});

describe('useBillingBannerSummary', () => {
  it('reads the billing area’s one summary key', async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useBillingBannerSummary(), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());

    expect(client.getQueryData(billingSummaryKey('t-1'))).toEqual(result.current.data);
    expect(getBillingSummary).toHaveBeenCalledOnce();
  });

  it('observes it with its own hour of freshness, not the page’s never-fresh read', () => {
    expect(BANNER_STALE_MS).toBe(3_600_000);
    const { client, wrapper } = setup();
    client.setQueryData(billingSummaryKey('t-1'), makeBillingSummary());
    renderHook(() => useBillingBannerSummary(), { wrapper });

    const observer = client.getQueryCache().find({ queryKey: billingSummaryKey('t-1') });

    expect(observer?.observers[0]?.options.staleTime).toBe(BANNER_STALE_MS);
  });

  it('does not refetch an answer the page just read, on a navigation between sections', () => {
    const { client, wrapper } = setup();
    client.setQueryData(billingSummaryKey('t-1'), makeBillingSummary());

    const first = renderHook(() => useBillingBannerSummary(), { wrapper });
    first.unmount();
    renderHook(() => useBillingBannerSummary(), { wrapper });

    expect(getBillingSummary).not.toHaveBeenCalled();
  });

  it('refetches after a billing mutation marked the key stale (a payment, then a remount)', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(billingSummaryKey('t-1'), makeBillingSummary());
    await invalidateBillingReads(client, 't-1');

    renderHook(() => useBillingBannerSummary(), { wrapper });

    await waitFor(() => expect(getBillingSummary).toHaveBeenCalledOnce());
  });

  it('never retries a failed read and keeps the answer it already holds', async () => {
    const earlier = makeBillingSummary({ status: 'PAST_DUE' });
    const { client, wrapper } = setup();
    client.setQueryData(billingSummaryKey('t-1'), earlier, {
      updatedAt: Date.now() - BANNER_STALE_MS - 120_000,
    });
    getBillingSummary.mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useBillingBannerSummary(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(getBillingSummary).toHaveBeenCalledOnce();
    expect(result.current.data).toEqual(earlier);
  });

  it('keys the read by the tenant of the section', async () => {
    useTenant.mockReturnValue({ tenantId: 't-2', tenantSlug: 'lavacar', role: 'MANAGER' });
    const { client, wrapper } = setup();

    renderHook(() => useBillingBannerSummary(), { wrapper });

    await waitFor(() => expect(client.getQueryData(billingSummaryKey('t-2'))).toBeDefined());
    expect(client.getQueryData(billingSummaryKey('t-1'))).toBeUndefined();
  });
});
