// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test-utils';
import { makeBillingPlan, makeBillingSummary, makePlanSave } from '../test/billing-test-data';
import { billingPlanKey } from './useBillingPlan';
import { billingSummaryKey } from './useBillingSummary';
import { useSavePlan } from './useSavePlan';

const saveBillingPlan = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ saveBillingPlan }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const BODY = { items: [{ featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const }] };
const CHARGES_KEY = ['billing', 'charges', 't-1', { limit: 5, offset: 0 }];

beforeEach(() => {
  vi.clearAllMocks();
  saveBillingPlan.mockResolvedValue(makePlanSave());
});

function setup() {
  const client = makeTestQueryClient();
  client.setQueryData(billingPlanKey('t-1'), makeBillingPlan());
  client.setQueryData(billingSummaryKey('t-1'), makeBillingSummary());
  client.setQueryData(CHARGES_KEY, { items: [] });
  const wrapper = ({ children }: { readonly children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { client, ...renderHook(() => useSavePlan(), { wrapper }) };
}

describe('useSavePlan', () => {
  it('puts the selection and answers with the save result', async () => {
    const { result } = setup();

    await act(async () => {
      await result.current.mutateAsync(BODY);
    });

    expect(saveBillingPlan).toHaveBeenCalledWith(BODY);
    await waitFor(() => expect(result.current.data).toEqual(makePlanSave()));
  });

  it('marks the plan, the summary and the charges stale, and patches none of them', async () => {
    const { client, result } = setup();
    const summaryBefore = client.getQueryData(billingSummaryKey('t-1'));

    await act(async () => {
      await result.current.mutateAsync(BODY);
    });

    await waitFor(() => {
      expect(client.getQueryState(billingPlanKey('t-1'))?.isInvalidated).toBe(true);
      expect(client.getQueryState(billingSummaryKey('t-1'))?.isInvalidated).toBe(true);
      expect(client.getQueryState(CHARGES_KEY)?.isInvalidated).toBe(true);
    });
    expect(client.getQueryData(billingSummaryKey('t-1'))).toBe(summaryBefore);
  });

  it('does not refresh the quote of the selection it saved (one quote POST per settled selection)', async () => {
    const quoteKey = [...billingPlanKey('t-1'), 'preview', 'plan-a', '[]'];
    const { client, result } = setup();
    client.setQueryData(quoteKey, { newTotalMinor: 1 });

    await act(async () => {
      await result.current.mutateAsync(BODY);
    });

    await waitFor(() =>
      expect(client.getQueryState(billingPlanKey('t-1'))?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(quoteKey)?.isInvalidated).toBe(false);
  });

  it('leaves every cache alone when the save is refused', async () => {
    saveBillingPlan.mockRejectedValue(new Error('refused'));
    const { client, result } = setup();

    await act(async () => {
      await result.current.mutateAsync(BODY).catch(() => undefined);
    });

    expect(client.getQueryState(billingPlanKey('t-1'))?.isInvalidated).toBe(false);
    expect(client.getQueryState(billingSummaryKey('t-1'))?.isInvalidated).toBe(false);
  });
});
