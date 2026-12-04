// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { makeTestQueryClient } from '@/test-utils';
import { NO_PAYMENT_RETURN, type PaymentReturn } from '../model/billing-payment-wait';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import {
  POLL_INTERVAL_MS,
  POLL_WINDOW_MS,
  usePaymentConfirmationPolling,
} from './usePaymentConfirmationPolling';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingSummary }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const SUMMARY_KEY = ['billing', 'summary', 't-1'];
const CHARGE_A = makeOpenCharge({ id: '10000000-0000-4000-8000-00000000000a' });
const CHARGE_B = makeOpenCharge({ id: '10000000-0000-4000-8000-00000000000b' });

const PENDING = makeBillingSummary({ openCharge: CHARGE_A, paymentConfirmationPending: true });
const PENDING_B = makeBillingSummary({ openCharge: CHARGE_B, paymentConfirmationPending: true });
const OPEN_LIVE_LINK = makeBillingSummary({ openCharge: CHARGE_A });
const PREPARING = makeBillingSummary({
  openCharge: makeOpenCharge({
    id: CHARGE_A.id,
    hasPaymentLink: false,
    paymentLinkExpiresAt: null,
  }),
});

interface Props {
  readonly summary: BillingSummaryReadyResponse;
  readonly returned?: PaymentReturn;
}

let client: QueryClient;

// The page seeds the cache before the tab mounts, so the observer never reads on mount by itself.
function setup(initial: Props) {
  client = makeTestQueryClient();
  client.setQueryData(SUMMARY_KEY, initial.summary);
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return renderHook(
    ({ summary, returned = NO_PAYMENT_RETURN }: Props) =>
      usePaymentConfirmationPolling({ summary, returned }),
    { wrapper, initialProps: initial },
  );
}

// A read that resolves at the end of the span notifies React from a `setTimeout(0)` it schedules then:
// the extra millisecond lets that timer run before the spec looks at the hook.
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(1);
  });
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  setVisibility('visible');
  getBillingSummary.mockResolvedValue(PENDING);
});

afterEach(() => {
  vi.useRealTimers();
  setVisibility('visible');
});

describe('usePaymentConfirmationPolling', () => {
  it('reads the summary every 5 seconds while a payment waits for its confirmation', async () => {
    setup({ summary: PENDING });
    expect(getBillingSummary).not.toHaveBeenCalled();

    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(1);
    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(2);
  });

  it('stops when the window is over and says so', async () => {
    const { result } = setup({ summary: PENDING });
    await advance(POLL_WINDOW_MS);
    const reads = getBillingSummary.mock.calls.length;

    expect(result.current.windowEnded).toBe(true);
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(POLL_WINDOW_MS / POLL_INTERVAL_MS);

    await advance(POLL_WINDOW_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(reads);
  });

  it('is not over before the window', async () => {
    const { result } = setup({ summary: PENDING });

    await advance(POLL_WINDOW_MS - 1_000);

    expect(result.current.windowEnded).toBe(false);
  });

  // The observer is turned on when the wait begins (the summary was stale), which reads once at once;
  // from then on it is the interval. Counted so a change in how React Query treats `enabled` is seen.
  it('reads once when the wait begins, then on the interval (named)', async () => {
    const { rerender } = setup({ summary: OPEN_LIVE_LINK });
    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).not.toHaveBeenCalled();

    rerender({ summary: PENDING });
    await advance(0);
    expect(getBillingSummary).toHaveBeenCalledTimes(1);

    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(2);
  });

  it('stops as soon as the summary stops being pending', async () => {
    const { rerender } = setup({ summary: PENDING });
    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(1);

    rerender({ summary: makeBillingSummary() });
    await advance(POLL_WINDOW_MS);

    expect(getBillingSummary).toHaveBeenCalledTimes(1);
  });

  it('does not read while the page is hidden, and reads again when it is visible', async () => {
    setup({ summary: PENDING });
    setVisibility('hidden');

    await advance(3 * POLL_INTERVAL_MS);
    expect(getBillingSummary).not.toHaveBeenCalled();

    setVisibility('visible');
    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalled();
  });

  it('keeps waiting on a visit where the summary already says the payment is pending, with no return call', async () => {
    const { result } = setup({ summary: PENDING, returned: NO_PAYMENT_RETURN });

    await advance(POLL_INTERVAL_MS);

    expect(getBillingSummary).toHaveBeenCalledTimes(1);
    expect(result.current.confirming).toBe(false);
  });

  it('never reads for an exempt tenant, nor without an open charge, nor for an open charge nobody paid (named)', async () => {
    const exempt = makeBillingSummary({
      exempt: true,
      canCancel: false,
      openCharge: CHARGE_A,
      paymentConfirmationPending: true,
    });
    for (const summary of [exempt, makeBillingSummary(), OPEN_LIVE_LINK]) {
      const { result, unmount } = setup({ summary });
      await advance(POLL_WINDOW_MS);
      expect(result.current.windowEnded).toBe(false);
      unmount();
    }

    expect(getBillingSummary).not.toHaveBeenCalled();
  });

  it('waits for a link still being created and stops when the link appears', async () => {
    getBillingSummary.mockResolvedValue(PREPARING);
    const { rerender } = setup({ summary: PREPARING });
    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(1);

    rerender({ summary: OPEN_LIVE_LINK });
    await advance(POLL_WINDOW_MS);

    expect(getBillingSummary).toHaveBeenCalledTimes(1);
  });

  it('starts a clean window for a different open charge (named)', async () => {
    const { result, rerender } = setup({ summary: PENDING });
    await advance(POLL_WINDOW_MS);
    expect(result.current.windowEnded).toBe(true);

    rerender({ summary: PENDING_B });

    expect(result.current.windowEnded).toBe(false);
    getBillingSummary.mockClear();
    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(1);
  });

  it('forgets a finished window once nothing waits, so a later payment is waited for again (named)', async () => {
    const { result, rerender } = setup({ summary: PREPARING });
    await advance(POLL_WINDOW_MS);
    expect(result.current.windowEnded).toBe(true);

    rerender({ summary: OPEN_LIVE_LINK });
    expect(result.current.windowEnded).toBe(false);
    rerender({ summary: PENDING });

    expect(result.current.windowEnded).toBe(false);
  });

  it('refreshes on demand, also after the wait is over', async () => {
    const { result } = setup({ summary: PENDING });
    await advance(POLL_WINDOW_MS);
    getBillingSummary.mockClear();

    await act(async () => result.current.refresh());

    expect(getBillingSummary).toHaveBeenCalledOnce();
  });

  it('hands out the same refresh callback between renders (the pane registers it)', () => {
    const { result, rerender } = setup({ summary: PENDING });
    const first = result.current.refresh;

    rerender({ summary: PENDING });

    expect(result.current.refresh).toBe(first);
  });
});

describe('usePaymentConfirmationPolling after a return', () => {
  const calling: PaymentReturn = { chargeId: CHARGE_A.id, settledAt: null };

  it('is confirming from the return until a summary read after the call arrives', async () => {
    const { result, rerender } = setup({ summary: OPEN_LIVE_LINK, returned: calling });
    expect(result.current.confirming).toBe(true);

    const settledAt = Date.now();
    rerender({ summary: OPEN_LIVE_LINK, returned: { chargeId: CHARGE_A.id, settledAt } });
    expect(result.current.confirming).toBe(true);

    await advance(POLL_INTERVAL_MS);
    expect(result.current.confirming).toBe(false);
  });

  it('keeps confirming when the read after the return fails, and polls again (named)', async () => {
    getBillingSummary.mockRejectedValueOnce(new Error('down')).mockResolvedValue(OPEN_LIVE_LINK);
    const returned = { chargeId: CHARGE_A.id, settledAt: Date.now() };
    const { result } = setup({ summary: OPEN_LIVE_LINK, returned });

    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(1);
    expect(result.current.confirming).toBe(true);

    await advance(POLL_INTERVAL_MS);
    expect(result.current.confirming).toBe(false);
  });

  it('stops polling once a read after the return says the payment is not pending (named)', async () => {
    getBillingSummary.mockResolvedValue(OPEN_LIVE_LINK);
    const returned = { chargeId: CHARGE_A.id, settledAt: Date.now() };
    const { result } = setup({ summary: OPEN_LIVE_LINK, returned });

    await advance(POLL_INTERVAL_MS);
    expect(getBillingSummary).toHaveBeenCalledTimes(1);
    expect(result.current.confirming).toBe(false);

    await advance(POLL_WINDOW_MS);

    expect(getBillingSummary).toHaveBeenCalledTimes(1);
    expect(result.current.windowEnded).toBe(false);
  });

  it('starts a fresh window when the same charge becomes pending again after the return (named)', async () => {
    getBillingSummary.mockResolvedValue(OPEN_LIVE_LINK);
    const returned = { chargeId: CHARGE_A.id, settledAt: Date.now() };
    const { result, rerender } = setup({ summary: OPEN_LIVE_LINK, returned });
    await advance(POLL_INTERVAL_MS);
    expect(result.current.windowEnded).toBe(false);

    rerender({ summary: PENDING, returned });
    await advance(POLL_WINDOW_MS - 1_000);
    expect(result.current.windowEnded).toBe(false);

    await advance(1_000);
    expect(result.current.windowEnded).toBe(true);
  });

  it('is not confirming a return that belongs to another charge (named)', () => {
    const { result } = setup({
      summary: makeBillingSummary({ openCharge: CHARGE_B }),
      returned: calling,
    });

    expect(result.current.confirming).toBe(false);
  });

  it('is not confirming, and does not poll, once the charge is paid', async () => {
    const { result } = setup({ summary: makeBillingSummary(), returned: calling });

    await advance(POLL_WINDOW_MS);

    expect(result.current.confirming).toBe(false);
    expect(getBillingSummary).not.toHaveBeenCalled();
  });
});
