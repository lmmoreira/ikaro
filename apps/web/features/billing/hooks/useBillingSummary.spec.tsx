// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { makeTestQueryClient } from '@/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBillingSummary } from '../test/billing-test-data';
import {
  billingSummaryKey,
  billingSummaryQueryOptions,
  invalidateBillingReads,
  useBillingSummary,
} from './useBillingSummary';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingSummary }));

const useTenant = vi.hoisted(() => vi.fn());
vi.mock('@/providers/tenant-provider', () => ({ useTenant }));

function setup(): { client: QueryClient; wrapper: React.FC<{ children: React.ReactNode }> } {
  const client = makeTestQueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}

beforeEach(() => {
  vi.clearAllMocks();
  useTenant.mockReturnValue({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' });
});

describe('billingSummaryKey', () => {
  it('is the shared key of the billing area', () => {
    expect(billingSummaryKey('t-1')).toEqual(['billing', 'summary', 't-1']);
  });
});

describe('billingSummaryQueryOptions', () => {
  it('is the shared key with a query that is never fresh', () => {
    const options = billingSummaryQueryOptions('t-1');

    expect(options.queryKey).toEqual(['billing', 'summary', 't-1']);
    expect(options.staleTime).toBe(0);
  });
});

describe('invalidateBillingReads', () => {
  it('marks the plan read stale, and not the quotes under its prefix', async () => {
    const { client } = setup();
    client.setQueryData(['billing', 'plan', 't-1'], { provisioning: true });
    client.setQueryData(['billing', 'plan', 't-1', 'preview', 'k'], { changes: [] });
    client.setQueryData(['billing', 'plan', 't-2'], { provisioning: true });

    await invalidateBillingReads(client, 't-1');

    const stale = (key: unknown[]) => client.getQueryState(key)?.isInvalidated;
    expect(stale(['billing', 'plan', 't-1'])).toBe(true);
    expect(stale(['billing', 'plan', 't-1', 'preview', 'k'])).toBe(false);
    expect(stale(['billing', 'plan', 't-2'])).toBe(false);
  });

  it('marks the summary and every page of the charge history stale for the tenant, and no other', async () => {
    const { client } = setup();
    client.setQueryData(['billing', 'summary', 't-1'], makeBillingSummary());
    client.setQueryData(['billing', 'charges', 't-1', { limit: 5, offset: 0 }], { items: [] });
    client.setQueryData(['billing', 'charges', 't-1', { limit: 5, offset: 5 }], { items: [] });
    client.setQueryData(['billing', 'summary', 't-2'], makeBillingSummary());

    await invalidateBillingReads(client, 't-1');

    const stale = (key: unknown[]) => client.getQueryState(key)?.isInvalidated;
    expect(stale(['billing', 'summary', 't-1'])).toBe(true);
    expect(stale(['billing', 'charges', 't-1', { limit: 5, offset: 0 }])).toBe(true);
    expect(stale(['billing', 'charges', 't-1', { limit: 5, offset: 5 }])).toBe(true);
    expect(stale(['billing', 'summary', 't-2'])).toBe(false);
  });
});

describe('invalidateBillingReads refetch option', () => {
  function mountObserver() {
    getBillingSummary.mockResolvedValue(makeBillingSummary());
    const { client, wrapper } = setup();
    renderHook(() => useBillingSummary(), { wrapper });
    return client;
  }

  it('refetches the summary a screen is reading, by default', async () => {
    const client = mountObserver();
    await waitFor(() => expect(getBillingSummary).toHaveBeenCalledTimes(1));

    await invalidateBillingReads(client, 't-1');

    expect(getBillingSummary).toHaveBeenCalledTimes(2);
  });

  it('with refetch false marks the reads stale and reads nothing, even with an observer mounted', async () => {
    const client = mountObserver();
    await waitFor(() => expect(getBillingSummary).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(client.getQueryState(['billing', 'summary', 't-1'])?.status).toBe('success'),
    );

    await invalidateBillingReads(client, 't-1', { refetch: false });

    expect(getBillingSummary).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(['billing', 'summary', 't-1'])?.isInvalidated).toBe(true);
  });
});

describe('useBillingSummary', () => {
  it('stores the answer under the shared key of the current tenant', async () => {
    const summary = makeBillingSummary();
    getBillingSummary.mockResolvedValue(summary);
    const { client, wrapper } = setup();

    const { result } = renderHook(() => useBillingSummary(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(client.getQueryData(['billing', 'summary', 't-1'])).toEqual(summary);
  });

  // The client is the only source and the answer is never treated as fresh: a revisit shows the earlier
  // answer and reads it again on mount (billing state changes outside the page).
  it('reads again on a revisit and replaces the cached answer', async () => {
    const earlier = makeBillingSummary({ status: 'PAST_DUE' });
    const current = makeBillingSummary({ status: 'ACTIVE' });
    getBillingSummary.mockResolvedValue(current);
    const { client, wrapper } = setup();
    client.setQueryData(['billing', 'summary', 't-1'], earlier);

    const { result } = renderHook(() => useBillingSummary(), { wrapper });

    expect(result.current.data).toEqual(earlier);
    await waitFor(() => expect(result.current.data).toEqual(current));
    expect(getBillingSummary).toHaveBeenCalledOnce();
  });

  // The production client is stale after 30 s; the hook overrides it, so an answer read a moment ago
  // is read again on a revisit (UC-113 A3: the page's own reads are never cached).
  it('reads again even when the cached answer was stored a moment ago', async () => {
    const earlier = makeBillingSummary({ status: 'ACTIVE' });
    const current = makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'NON_PAYMENT' });
    getBillingSummary.mockResolvedValue(current);
    const { client, wrapper } = setup();
    client.setQueryData(['billing', 'summary', 't-1'], earlier);

    const { result } = renderHook(() => useBillingSummary(), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(current));
    expect(getBillingSummary).toHaveBeenCalledOnce();
  });

  it('keeps the cached answer and reports the error when the read fails', async () => {
    const earlier = makeBillingSummary({ status: 'ACTIVE' });
    getBillingSummary.mockRejectedValue(new Error('down'));
    const { client, wrapper } = setup();
    client.setQueryData(['billing', 'summary', 't-1'], earlier);

    const { result } = renderHook(() => useBillingSummary(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toEqual(earlier);
  });

  it('reports a failed first read as an error with no data', async () => {
    getBillingSummary.mockRejectedValue(new Error('boom'));
    const { wrapper } = setup();

    const { result } = renderHook(() => useBillingSummary(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  // The tenant is in the key, so a tenant switch never renders the previous tenant's summary.
  it('shows no stale data after the tenant changes', async () => {
    const first = makeBillingSummary({ status: 'PAST_DUE' });
    const second = makeBillingSummary({ status: 'ACTIVE' });
    getBillingSummary.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const { wrapper } = setup();

    const { result, rerender } = renderHook(() => useBillingSummary(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(first));

    useTenant.mockReturnValue({ tenantId: 't-2', tenantSlug: 'outro', role: 'MANAGER' });
    rerender();

    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toEqual(second));
  });
});
