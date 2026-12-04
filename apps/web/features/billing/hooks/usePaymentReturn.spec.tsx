// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { usePaymentReturn } from './usePaymentReturn';

const reportPaymentReturn = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ reportPaymentReturn }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const CHARGE = '10000000-0000-4000-8000-000000000001';
const MARKER_KEY = 'billing.payReturn:t-1';
const SUMMARY_KEY = ['billing', 'summary', 't-1'];
const CHARGES_KEY = ['billing', 'charges', 't-1'];

let client: QueryClient;

function mountHook(options: { strict?: boolean } = {}) {
  client ??= makeTestQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: React.ReactNode }) => {
    const tree = React.createElement(QueryClientProvider, { client }, children);
    return options.strict ? React.createElement(React.StrictMode, null, tree) : tree;
  };
  return { invalidate, ...renderHook(() => usePaymentReturn(), { wrapper }) };
}

function visit(search: string): void {
  globalThis.history.replaceState(null, '', `/dashboard/billing${search}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.sessionStorage.clear();
  visit('');
  client = makeTestQueryClient();
  reportPaymentReturn.mockResolvedValue({ status: 'PENDING', paymentConfirmationPending: true });
});

describe('usePaymentReturn', () => {
  it('reports the return of the charge in the address once, then reads the summary again', async () => {
    visit(`?payment=return&charge=${CHARGE}`);
    const { result, invalidate } = mountHook();

    expect(result.current.chargeId).toBe(CHARGE);
    await waitFor(() => expect(result.current.settledAt).not.toBeNull());

    expect(reportPaymentReturn).toHaveBeenCalledOnce();
    expect(reportPaymentReturn.mock.calls[0]?.[0]).toBe(CHARGE);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: CHARGES_KEY });
    expect(globalThis.location.search).toBe('');
  });

  it('reports the return the stored marker names when the address carries none', async () => {
    globalThis.sessionStorage.setItem(MARKER_KEY, CHARGE);
    const { result } = mountHook();

    await waitFor(() => expect(result.current.settledAt).not.toBeNull());

    expect(reportPaymentReturn.mock.calls[0]?.[0]).toBe(CHARGE);
    expect(globalThis.sessionStorage.getItem(MARKER_KEY)).toBeNull();
  });

  it('makes no call and no read when this visit is not a return (named)', async () => {
    const { result, invalidate } = mountHook();

    await Promise.resolve();

    expect(result.current).toEqual({ chargeId: null, settledAt: null });
    expect(reportPaymentReturn).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('is still unsettled while the call runs', async () => {
    let release: (value: unknown) => void = () => undefined;
    reportPaymentReturn.mockReturnValue(new Promise((resolve) => (release = resolve)));
    visit(`?payment=return&charge=${CHARGE}`);
    const { result } = mountHook();

    await waitFor(() => expect(reportPaymentReturn).toHaveBeenCalled());
    expect(result.current).toEqual({ chargeId: CHARGE, settledAt: null });

    release({ status: 'PAID', paymentConfirmationPending: false });
    await waitFor(() => expect(result.current.settledAt).not.toBeNull());
  });

  // A reload during the call mounts the hook again: the marker and the address were cleared before the
  // call, so it finds nothing to report (named).
  it('makes no second call when the page mounts again during the call (named)', async () => {
    reportPaymentReturn.mockReturnValue(new Promise(() => undefined));
    visit(`?payment=return&charge=${CHARGE}`);
    globalThis.sessionStorage.setItem(MARKER_KEY, CHARGE);
    const first = mountHook();
    await waitFor(() => expect(reportPaymentReturn).toHaveBeenCalledOnce());
    first.unmount();

    const second = mountHook();

    expect(second.result.current.chargeId).toBeNull();
    expect(reportPaymentReturn).toHaveBeenCalledOnce();
  });

  it('makes one call under StrictMode, which runs the effect twice (named)', async () => {
    visit(`?payment=return&charge=${CHARGE}`);
    const { result } = mountHook({ strict: true });

    await waitFor(() => expect(result.current.settledAt).not.toBeNull());

    expect(reportPaymentReturn).toHaveBeenCalledOnce();
  });

  it('does not retry a refusal (the 404 of a charge the tenant does not own), and still reads the summary again', async () => {
    reportPaymentReturn.mockRejectedValue(
      new ApiError(404, 'x', { code: 'BILLING_CHARGE_NOT_FOUND' }),
    );
    visit(`?payment=return&charge=${CHARGE}`);
    const { result, invalidate } = mountHook();

    await waitFor(() => expect(result.current.settledAt).not.toBeNull());

    expect(reportPaymentReturn).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY });
  });
});

describe('usePaymentReturn when the report is lost on the way (named)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function advance(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it.each([
    ['no answer at all', new ApiError(0, 'Network Error')],
    ['a server failure', new ApiError(503, 'x')],
  ])(
    'sends it again after %s, 2 seconds later, and stops once it gets through',
    async (_name, error) => {
      reportPaymentReturn.mockRejectedValueOnce(error);
      visit(`?payment=return&charge=${CHARGE}`);
      const { result } = mountHook();
      await advance(0);
      expect(reportPaymentReturn).toHaveBeenCalledTimes(1);
      expect(result.current.settledAt).toBeNull();

      await advance(2_000);

      expect(reportPaymentReturn).toHaveBeenCalledTimes(2);
      expect(reportPaymentReturn.mock.calls.every(([charge]) => charge === CHARGE)).toBe(true);
      expect(result.current.settledAt).not.toBeNull();
      await advance(60_000);
      expect(reportPaymentReturn).toHaveBeenCalledTimes(2);
    },
  );

  it('tries three times in all, 2 and 5 seconds apart, then gives up and still reads the summary', async () => {
    reportPaymentReturn.mockRejectedValue(new ApiError(0, 'Network Error'));
    visit(`?payment=return&charge=${CHARGE}`);
    const { result, invalidate } = mountHook();
    await advance(0);
    expect(reportPaymentReturn).toHaveBeenCalledTimes(1);

    await advance(1_999);
    expect(reportPaymentReturn).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(reportPaymentReturn).toHaveBeenCalledTimes(2);
    await advance(4_999);
    expect(reportPaymentReturn).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(reportPaymentReturn).toHaveBeenCalledTimes(3);

    await advance(60_000);
    expect(reportPaymentReturn).toHaveBeenCalledTimes(3);
    expect(result.current.settledAt).not.toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY });
  });

  it('is still confirming while it retries, so the page never offers "Pagar agora" in between', async () => {
    reportPaymentReturn.mockRejectedValueOnce(new ApiError(0, 'Network Error'));
    visit(`?payment=return&charge=${CHARGE}`);
    const { result } = mountHook();

    await advance(1_000);

    expect(result.current).toEqual({ chargeId: CHARGE, settledAt: null });
  });

  it('starts no second chain when the page mounts again during a retry', async () => {
    reportPaymentReturn.mockRejectedValue(new ApiError(0, 'Network Error'));
    visit(`?payment=return&charge=${CHARGE}`);
    const first = mountHook();
    await advance(0);
    first.unmount();

    const second = mountHook();
    await advance(10_000);

    expect(second.result.current.chargeId).toBeNull();
    expect(reportPaymentReturn).toHaveBeenCalledTimes(3);
  });
});
