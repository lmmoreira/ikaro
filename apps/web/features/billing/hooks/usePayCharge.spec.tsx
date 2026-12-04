// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { usePayCharge } from './usePayCharge';

const createPaymentLink = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ createPaymentLink }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const CHARGE = '10000000-0000-4000-8000-000000000001';
const URL = 'https://pay.example.com/i/abc';
const MARKER_KEY = 'billing.payReturn:t-1';
const SUMMARY_KEY = ['billing', 'summary', 't-1'];
const CHARGES_KEY = ['billing', 'charges', 't-1'];

const assign = vi.fn();
let client: QueryClient;

function setup() {
  client = makeTestQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { invalidate, ...renderHook(() => usePayCharge(), { wrapper }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.sessionStorage.clear();
  vi.stubGlobal('location', { ...globalThis.location, assign });
});

afterEach(() => vi.unstubAllGlobals());

describe('usePayCharge', () => {
  it('posts payment-link once for the given charge and navigates to the hosted page', async () => {
    createPaymentLink.mockResolvedValue({ status: 'PENDING', paymentUrl: URL, expiresAt: null });
    const { result } = setup();

    act(() => result.current.pay(CHARGE));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(URL));
    expect(createPaymentLink).toHaveBeenCalledOnce();
    expect(createPaymentLink.mock.calls[0]?.[0]).toBe(CHARGE);
  });

  it('writes the tenant-scoped return marker before the browser leaves', async () => {
    createPaymentLink.mockResolvedValue({ status: 'OVERDUE', paymentUrl: URL, expiresAt: null });
    let markerAtNavigation: string | null = null;
    assign.mockImplementation(() => {
      markerAtNavigation = globalThis.sessionStorage.getItem(MARKER_KEY);
    });
    const { result } = setup();

    act(() => result.current.pay(CHARGE));

    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(markerAtNavigation).toBe(CHARGE);
  });

  it('answers an already-paid charge by reading the summary again: no navigation, no marker (named)', async () => {
    createPaymentLink.mockResolvedValue({ status: 'PAID', paymentUrl: null, expiresAt: null });
    const { result, invalidate } = setup();

    act(() => result.current.pay(CHARGE));

    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(assign).not.toHaveBeenCalled();
    expect(globalThis.sessionStorage.getItem(MARKER_KEY)).toBeNull();
    expect(result.current.failure).toBeNull();
  });

  it('invalidates the shared summary key after a success', async () => {
    createPaymentLink.mockResolvedValue({ status: 'PENDING', paymentUrl: URL, expiresAt: null });
    const { result, invalidate } = setup();

    act(() => result.current.pay(CHARGE));

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: CHARGES_KEY });
  });

  it.each([
    ['BILLING_CHARGE_NOT_PAYABLE', 409, 'NOT_PAYABLE'],
    ['BILLING_PROVIDER_UNAVAILABLE', 503, 'PROVIDER_UNAVAILABLE'],
    ['BILLING_ADDRESS_REQUIRED', 422, 'ADDRESS_REQUIRED'],
    ['BILLING_CHARGE_NOT_FOUND', 404, 'NOT_FOUND'],
  ])(
    'keeps %s as a failure of that charge and reads the summary again',
    async (code, status, kind) => {
      const error = new ApiError(status, 'detail', { code });
      createPaymentLink.mockRejectedValue(error);
      const { result, invalidate } = setup();

      act(() => result.current.pay(CHARGE));

      await waitFor(() => expect(result.current.failure).not.toBeNull());
      expect(result.current.failure).toEqual({ chargeId: CHARGE, kind, error });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY });
      expect(assign).not.toHaveBeenCalled();
      expect(globalThis.sessionStorage.getItem(MARKER_KEY)).toBeNull();
    },
  );

  it('is pending while the call runs, and a new call clears the previous failure', async () => {
    createPaymentLink.mockRejectedValueOnce(
      new ApiError(503, 'x', { code: 'BILLING_PROVIDER_UNAVAILABLE' }),
    );
    const { result } = setup();
    act(() => result.current.pay(CHARGE));
    await waitFor(() => expect(result.current.failure).not.toBeNull());

    let release: (value: unknown) => void = () => undefined;
    createPaymentLink.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    act(() => result.current.pay(CHARGE));

    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(result.current.failure).toBeNull();
    await act(async () => release({ status: 'PAID', paymentUrl: null, expiresAt: null }));
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it('returns the same failure object between renders (the pane registers it)', async () => {
    createPaymentLink.mockRejectedValue(new ApiError(500, 'x'));
    const { result, rerender } = setup();
    act(() => result.current.pay(CHARGE));
    await waitFor(() => expect(result.current.failure).not.toBeNull());
    const first = result.current.failure;

    rerender();

    expect(result.current.failure).toBe(first);
  });
});
