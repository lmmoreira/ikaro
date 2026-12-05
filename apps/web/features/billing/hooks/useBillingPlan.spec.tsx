// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test-utils';
import { makeBillingPlan } from '../test/billing-test-data';
import { billingPlanKey, useBillingPlan } from './useBillingPlan';

const getBillingPlan = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingPlan }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

function wrapperFor(client = makeTestQueryClient()) {
  return ({ children }: { readonly children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
  vi.clearAllMocks();
  getBillingPlan.mockResolvedValue(makeBillingPlan());
});

describe('useBillingPlan', () => {
  it('reads nothing until the tab is opened', () => {
    renderHook(() => useBillingPlan(false), { wrapper: wrapperFor() });

    expect(getBillingPlan).not.toHaveBeenCalled();
  });

  it('reads the plan once the tab is enabled', async () => {
    const { result } = renderHook(() => useBillingPlan(true), { wrapper: wrapperFor() });

    await waitFor(() => expect(result.current.data).toEqual(makeBillingPlan()));
  });

  it('reads again on a revisit even when it was stored a moment ago', async () => {
    const client = makeTestQueryClient();
    client.setQueryData(billingPlanKey('t-1'), makeBillingPlan());

    renderHook(() => useBillingPlan(true), { wrapper: wrapperFor(client) });

    await waitFor(() => expect(getBillingPlan).toHaveBeenCalledOnce());
  });

  it('keys the cache by tenant', () => {
    expect(billingPlanKey('t-1')).toEqual(['billing', 'plan', 't-1']);
  });
});
