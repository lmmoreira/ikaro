// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBillingSummary } from '../test/billing-test-data';
import { billingSummaryKey, useBillingSummary } from './useBillingSummary';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingSummary }));

const useTenant = vi.hoisted(() => vi.fn());
vi.mock('@/providers/tenant-provider', () => ({ useTenant }));

function setup(): { client: QueryClient; wrapper: React.FC<{ children: React.ReactNode }> } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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

describe('useBillingSummary', () => {
  it('stores the answer under the shared key of the current tenant', async () => {
    const summary = makeBillingSummary();
    getBillingSummary.mockResolvedValue(summary);
    const { client, wrapper } = setup();

    const { result } = renderHook(() => useBillingSummary(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(client.getQueryData(['billing', 'summary', 't-1'])).toEqual(summary);
  });

  it('starts from the server read without fetching again at once', () => {
    const summary = makeBillingSummary();
    getBillingSummary.mockResolvedValue(summary);
    const { client, wrapper } = setup();

    const { result } = renderHook(() => useBillingSummary(summary), { wrapper });

    expect(result.current.data).toEqual(summary);
    expect(client.getQueryState(['billing', 'summary', 't-1'])?.status).toBe('success');
    expect(getBillingSummary).not.toHaveBeenCalled();
  });

  // The query client outlives a client navigation: a revisit inside the stale window finds the earlier
  // answer, and the fresher server read of the page must replace it (`initialData` alone is ignored).
  it('replaces a cached answer with the fresher server read of the page', async () => {
    const earlier = makeBillingSummary({ status: 'PAST_DUE' });
    const fresher = makeBillingSummary({ status: 'ACTIVE' });
    const { client, wrapper } = setup();
    client.setQueryData(['billing', 'summary', 't-1'], earlier);

    const { result } = renderHook(() => useBillingSummary(fresher), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(fresher));
    expect(getBillingSummary).not.toHaveBeenCalled();
  });

  it('does not undo a client update when the server hands over the same answer again', async () => {
    const server = makeBillingSummary({ status: 'PAST_DUE' });
    const polled = makeBillingSummary({ status: 'ACTIVE' });
    const { client, wrapper } = setup();
    const { result, rerender } = renderHook(() => useBillingSummary(server), { wrapper });

    act(() => client.setQueryData(['billing', 'summary', 't-1'], polled));
    rerender();

    expect(result.current.data).toEqual(polled);
  });

  it('takes a new server answer over a client update made before it', async () => {
    const first = makeBillingSummary({ status: 'PAST_DUE' });
    const polled = makeBillingSummary({ status: 'TRIALING' });
    const next = makeBillingSummary({ status: 'ACTIVE' });
    const { client, wrapper } = setup();
    const { result, rerender } = renderHook(
      ({ server }: { server: ReturnType<typeof makeBillingSummary> }) => useBillingSummary(server),
      { wrapper, initialProps: { server: first } },
    );
    act(() => client.setQueryData(['billing', 'summary', 't-1'], polled));

    rerender({ server: next });

    await waitFor(() => expect(result.current.data).toEqual(next));
  });

  // The server read failed (no `initialData`) while an earlier answer is cached: that answer is not
  // known to be current, so it is read again rather than trusted for the stale window.
  it('refetches a cached answer when the server read failed', async () => {
    const earlier = makeBillingSummary({ status: 'ACTIVE' });
    const current = makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'OPERATOR' });
    getBillingSummary.mockResolvedValue(current);
    const { client, wrapper } = setup();
    client.setQueryData(['billing', 'summary', 't-1'], earlier);

    const { result } = renderHook(() => useBillingSummary(undefined), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(current));
    expect(getBillingSummary).toHaveBeenCalledOnce();
  });

  it('keeps the cached answer but reports the error when that refetch fails too', async () => {
    const earlier = makeBillingSummary({ status: 'ACTIVE' });
    getBillingSummary.mockRejectedValue(new Error('down'));
    const { client, wrapper } = setup();
    client.setQueryData(['billing', 'summary', 't-1'], earlier);

    const { result } = renderHook(() => useBillingSummary(undefined), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toEqual(earlier);
  });

  it('does not refetch when there is nothing cached and nothing from the server yet', async () => {
    getBillingSummary.mockResolvedValue(makeBillingSummary());
    const { wrapper } = setup();

    const { result } = renderHook(() => useBillingSummary(undefined), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getBillingSummary).toHaveBeenCalledOnce();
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

  it('reports a failed read as an error, not as data', async () => {
    getBillingSummary.mockRejectedValue(new Error('boom'));
    const { wrapper } = setup();

    const { result } = renderHook(() => useBillingSummary(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});
