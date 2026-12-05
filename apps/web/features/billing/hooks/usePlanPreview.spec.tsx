// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingPlanSelectionRequest } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { makePlanPreview } from '../test/billing-test-data';
import { PLAN_PREVIEW_DEBOUNCE_MS, usePlanPreview } from './usePlanPreview';

const previewBillingPlan = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ previewBillingPlan }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const wrapper = ({ children }: { readonly children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client: makeTestQueryClient() }, children);

const PLAN = 'plan-a';
const HOTSITE: BillingPlanSelectionRequest = {
  items: [{ featureKey: 'HOTSITE', tier: 'STANDARD' }],
};
const WITH_FORM: BillingPlanSelectionRequest = {
  items: [
    { featureKey: 'HOTSITE', tier: 'STANDARD' },
    { featureKey: 'LEAD_FORM', tier: 'STANDARD' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  previewBillingPlan.mockResolvedValue(makePlanPreview({ newTotalMinor: 6800 }));
});

describe('usePlanPreview', () => {
  it('asks for nothing while there is no body to quote', async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => usePlanPreview(null, PLAN), { wrapper });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(PLAN_PREVIEW_DEBOUNCE_MS + 50);
      });

      expect(previewBillingPlan).not.toHaveBeenCalled();
      expect(result.current.quote).toBeNull();
      expect(result.current.isLoading).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('quotes the selection and hands the request the abort signal', async () => {
    const { result } = renderHook(() => usePlanPreview(HOTSITE, PLAN), { wrapper });

    await waitFor(() => expect(result.current.quote?.newTotalMinor).toBe(6800));
    expect(previewBillingPlan).toHaveBeenCalledWith(HOTSITE, expect.any(AbortSignal));
  });

  it('asks once for a run of edits, not once per edit', async () => {
    const { rerender } = renderHook(({ body }) => usePlanPreview(body, PLAN), {
      wrapper,
      initialProps: { body: HOTSITE as BillingPlanSelectionRequest | null },
    });
    await waitFor(() => expect(previewBillingPlan).toHaveBeenCalledTimes(1));

    rerender({ body: WITH_FORM });
    rerender({ body: HOTSITE });
    rerender({ body: WITH_FORM });
    await waitFor(() => expect(previewBillingPlan).toHaveBeenCalledTimes(2));

    expect(previewBillingPlan).toHaveBeenLastCalledWith(WITH_FORM, expect.any(AbortSignal));
  });

  it('shows no quote while the one cached belongs to the previous selection', async () => {
    const { result, rerender } = renderHook(({ body }) => usePlanPreview(body, PLAN), {
      wrapper,
      initialProps: { body: HOTSITE as BillingPlanSelectionRequest | null },
    });
    await waitFor(() => expect(result.current.quote).not.toBeNull());

    rerender({ body: WITH_FORM });

    // The previous selection's quote is never shown for the new one.
    expect(result.current.quote).toBeNull();
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.quote).not.toBeNull());
  });

  it('asks again when the selection goes back to one quoted earlier, never showing its old answer', async () => {
    const client = makeTestQueryClient();
    const sharedWrapper = ({ children }: { readonly children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);
    const { result, rerender } = renderHook(({ body }) => usePlanPreview(body, PLAN), {
      wrapper: sharedWrapper,
      initialProps: { body: HOTSITE as BillingPlanSelectionRequest | null },
    });
    await waitFor(() => expect(result.current.quote?.newTotalMinor).toBe(6800));
    rerender({ body: WITH_FORM });
    await waitFor(() => expect(previewBillingPlan).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.quote).not.toBeNull());

    // Back to the first selection: its price may have moved, so the answer is asked for again and
    // nothing is shown (and nothing can be saved) until it lands.
    let answer: (value: unknown) => void = () => undefined;
    previewBillingPlan.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    rerender({ body: HOTSITE });
    await waitFor(() => expect(previewBillingPlan).toHaveBeenCalledTimes(3));

    expect(result.current.quote).toBeNull();
    expect(result.current.isLoading).toBe(true);
    await act(async () => answer(makePlanPreview({ newTotalMinor: 7100 })));
    await waitFor(() => expect(result.current.quote?.newTotalMinor).toBe(7100));
  });

  it('asks again over the same selection when the plan under it changed', async () => {
    const { result, rerender } = renderHook(({ plan }) => usePlanPreview(HOTSITE, plan), {
      wrapper,
      initialProps: { plan: 'plan-a' },
    });
    await waitFor(() => expect(result.current.quote?.newTotalMinor).toBe(6800));

    // Another manager (or a payment) changed the plan: the same items are another question.
    let answer: (value: unknown) => void = () => undefined;
    previewBillingPlan.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    rerender({ plan: 'plan-b' });
    await waitFor(() => expect(previewBillingPlan).toHaveBeenCalledTimes(2));

    expect(result.current.quote).toBeNull();
    await act(async () => answer(makePlanPreview({ newTotalMinor: 9100 })));
    await waitFor(() => expect(result.current.quote?.newTotalMinor).toBe(9100));
  });

  it('does not retry a quote the server refused', async () => {
    previewBillingPlan.mockRejectedValue(new ApiError(422, 'refused'));
    const { result } = renderHook(() => usePlanPreview(HOTSITE, PLAN), { wrapper });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiError));
    expect(previewBillingPlan).toHaveBeenCalledTimes(1);
    expect(result.current.quote).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });
});
