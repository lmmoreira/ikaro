// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { useCancelSubscription } from './useCancelSubscription';

const cancelBillingSubscription = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ cancelBillingSubscription }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const SUMMARY_KEY = ['billing', 'summary', 't-1'];
const CHARGES_KEY = ['billing', 'charges', 't-1'];

let client: QueryClient;

function setup() {
  client = makeTestQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { invalidate, ...renderHook(() => useCancelSubscription(), { wrapper }) };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useCancelSubscription', () => {
  it('posts the cancel once and resolves with the answer', async () => {
    cancelBillingSubscription.mockResolvedValue({ cancelAt: '2026-11-10T02:59:59.999Z' });
    const { result } = setup();

    let answer: unknown;
    await act(async () => {
      answer = await result.current.mutateAsync();
    });

    expect(cancelBillingSubscription).toHaveBeenCalledOnce();
    expect(answer).toEqual({ cancelAt: '2026-11-10T02:59:59.999Z' });
  });

  it('invalidates the summary and the charge history after a success', async () => {
    cancelBillingSubscription.mockResolvedValue({ status: 'SUSPENDED', cancelAt: null });
    const { result, invalidate } = setup();

    await act(async () => {
      await result.current.mutateAsync();
    });

    const keys = invalidate.mock.calls.map((call) => call[0]?.queryKey);
    expect(keys).toContainEqual(SUMMARY_KEY);
    expect(keys).toContainEqual(CHARGES_KEY);
  });

  it('settles only after the invalidation resolved, so the page never navigates on the old reading', async () => {
    cancelBillingSubscription.mockResolvedValue({ cancelAt: '2026-11-10T02:59:59.999Z' });
    const { result, invalidate } = setup();
    // `invalidateBillingReads` invalidates three keys, so every pending promise is released.
    const releases: Array<() => void> = [];
    const release = () => releases.forEach((resolve) => resolve());
    invalidate.mockImplementation(() => new Promise<void>((resolve) => releases.push(resolve)));
    let settled = false;

    void result.current.mutateAsync().then(() => {
      settled = true;
    });
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(settled).toBe(false);

    release();
    await waitFor(() => expect(settled).toBe(true));
  });

  it('invalidates after a refusal too, because the real state may differ from the page read', async () => {
    cancelBillingSubscription.mockRejectedValue(
      new ApiError(409, 'x', { code: 'BILLING_ALREADY_CANCELLING' }),
    );
    const { result, invalidate } = setup();

    await act(async () => {
      await expect(result.current.mutateAsync()).rejects.toBeInstanceOf(ApiError);
    });

    expect(invalidate.mock.calls.map((call) => call[0]?.queryKey)).toContainEqual(SUMMARY_KEY);
  });
});
