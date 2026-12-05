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
    const { result } = renderHook(() => usePlanPreview(null), { wrapper });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, PLAN_PREVIEW_DEBOUNCE_MS + 50));
    });

    expect(previewBillingPlan).not.toHaveBeenCalled();
    expect(result.current.quote).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('quotes the selection and hands the request the abort signal', async () => {
    const { result } = renderHook(() => usePlanPreview(HOTSITE), { wrapper });

    await waitFor(() => expect(result.current.quote?.newTotalMinor).toBe(6800));
    expect(previewBillingPlan).toHaveBeenCalledWith(HOTSITE, expect.any(AbortSignal));
  });

  it('asks once for a run of edits, not once per edit', async () => {
    const { rerender } = renderHook(({ body }) => usePlanPreview(body), {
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
    const { result, rerender } = renderHook(({ body }) => usePlanPreview(body), {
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

  it('does not retry a quote the server refused', async () => {
    previewBillingPlan.mockRejectedValue(new ApiError(422, 'refused'));
    const { result } = renderHook(() => usePlanPreview(HOTSITE), { wrapper });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiError));
    expect(previewBillingPlan).toHaveBeenCalledTimes(1);
    expect(result.current.quote).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });
});
