// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { makeOpenCharge } from '../test/billing-test-data';
import { useReactivateSubscription } from './useReactivateSubscription';

const reactivateBillingSubscription = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ reactivateBillingSubscription }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const SUMMARY_KEY = ['billing', 'summary', 't-1'];
const CHARGES_KEY = ['billing', 'charges', 't-1'];
const RECOVERY = makeOpenCharge({ id: '10000000-0000-4000-8000-0000000000aa', kind: 'RECOVERY' });

let client: QueryClient;
const pay = vi.fn();

function setup() {
  client = makeTestQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { invalidate, ...renderHook(() => useReactivateSubscription(pay), { wrapper }) };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useReactivateSubscription', () => {
  it('posts the reactivate once and then opens the hosted page of the recovery charge, once', async () => {
    reactivateBillingSubscription.mockResolvedValue({ cancelAt: null, openCharge: RECOVERY });
    const { result } = setup();

    act(() => result.current.reactivate());

    await waitFor(() => expect(pay).toHaveBeenCalledOnce());
    expect(pay).toHaveBeenCalledWith(RECOVERY.id);
    expect(reactivateBillingSubscription).toHaveBeenCalledOnce();
    // The page opens the hosted page only after the POST answered.
    expect(reactivateBillingSubscription.mock.invocationCallOrder[0]).toBeLessThan(
      pay.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('only refreshes when an undone scheduled cancel carries no charge: no payment call', async () => {
    reactivateBillingSubscription.mockResolvedValue({ cancelAt: null, openCharge: null });
    const { result, invalidate } = setup();

    act(() => result.current.reactivate());

    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(pay).not.toHaveBeenCalled();
  });

  it('invalidates the summary and the charge history after every answer', async () => {
    reactivateBillingSubscription.mockResolvedValue({ cancelAt: null, openCharge: null });
    const { result, invalidate } = setup();

    act(() => result.current.reactivate());

    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    const keys = invalidate.mock.calls.map((call) => call[0]?.queryKey);
    expect(keys).toContainEqual(SUMMARY_KEY);
    expect(keys).toContainEqual(CHARGES_KEY);
  });

  it.each([
    ['the provider is down (A3)', 503, 'BILLING_PROVIDER_UNAVAILABLE', 'PROVIDER_UNAVAILABLE'],
    ['the billing address is missing (A6)', 422, 'BILLING_ADDRESS_REQUIRED', 'ADDRESS_REQUIRED'],
    ['the undo date just passed (A7)', 409, 'BILLING_REACTIVATE_NOT_ALLOWED', 'NOT_ALLOWED'],
    ['anything else', 500, 'SOMETHING_ELSE', 'UNKNOWN'],
  ])(
    'reports a refusal when %s, calls no payment and still refreshes',
    async (_n, status, code, kind) => {
      const refusal = new ApiError(status, 'x', { code });
      reactivateBillingSubscription.mockRejectedValue(refusal);
      const { result, invalidate } = setup();

      act(() => result.current.reactivate());

      await waitFor(() => expect(result.current.failure).not.toBeNull());
      expect(result.current.failure).toEqual({ kind, error: refusal });
      expect(pay).not.toHaveBeenCalled();
      expect(invalidate.mock.calls.map((call) => call[0]?.queryKey)).toContainEqual(SUMMARY_KEY);
    },
  );

  it('clears the failure when the manager tries again', async () => {
    reactivateBillingSubscription.mockRejectedValueOnce(
      new ApiError(503, 'x', { code: 'BILLING_PROVIDER_UNAVAILABLE' }),
    );
    reactivateBillingSubscription.mockResolvedValueOnce({ cancelAt: null, openCharge: RECOVERY });
    const { result } = setup();

    act(() => result.current.reactivate());
    await waitFor(() => expect(result.current.failure).not.toBeNull());
    act(() => result.current.reactivate());

    await waitFor(() => expect(result.current.failure).toBeNull());
    await waitFor(() => expect(pay).toHaveBeenCalledWith(RECOVERY.id));
  });
});
