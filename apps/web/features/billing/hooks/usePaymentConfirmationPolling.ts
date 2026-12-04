import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { useTenant } from '@/providers/tenant-provider';
import {
  isConfirmingReturn,
  waitingChargeId,
  type PaymentReturn,
} from '../model/billing-payment-wait';
import { billingSummaryKey, billingSummaryQueryOptions } from './useBillingSummary';

export const POLL_INTERVAL_MS = 5_000;
export const POLL_WINDOW_MS = 60_000;

export interface PaymentWait {
  // The page returned from paying the open charge and no summary read since has said what happened.
  readonly confirming: boolean;
  // The 60 s window for the open charge is over and the charge is still waiting.
  readonly windowEnded: boolean;
  readonly refresh: () => void;
  readonly refreshing: boolean;
}

interface WindowState {
  readonly chargeId: string | null;
  readonly ended: boolean;
}

// The 60 s window of one wait. It belongs to the charge being waited on: a different charge, or no
// wait at all, starts from a clean window (adjusted while rendering, as React documents for state that
// follows a changed value, not from an effect).
function useWaitWindow(waiting: string | null): boolean {
  const [state, setState] = useState<WindowState>({ chargeId: null, ended: false });
  if (state.chargeId !== waiting) setState({ chargeId: waiting, ended: false });

  useEffect(() => {
    if (waiting === null) return;
    const timer = setTimeout(
      () =>
        setState((current) =>
          current.chargeId === waiting ? { ...current, ended: true } : current,
        ),
      POLL_WINDOW_MS,
    );
    return () => clearTimeout(timer);
  }, [waiting]);

  return waiting !== null && state.chargeId === waiting && state.ended;
}

// When the summary in the cache was last written (0 before any read). It re-renders the hook on every
// write, also one that brings the same data as before: the page's own observer would not, because it
// only re-renders for what it reads, and "a read after the return arrived" is exactly that case.
function useSummaryUpdatedAt(tenantId: string): number {
  const queryClient = useQueryClient();
  return useSyncExternalStore(
    (notify) => queryClient.getQueryCache().subscribe(notify),
    () => queryClient.getQueryState(billingSummaryKey(tenantId))?.dataUpdatedAt ?? 0,
    () => 0,
  );
}

// Reads the summary every 5 s while the page waits for a payment to be confirmed (UC-117 A3) and for
// about a minute, then stops and says so. It observes the shared summary query a second time: the
// page's own observer keeps the data on screen, this one only adds the interval, and React Query
// pauses an interval while the tab is hidden. It never reads on mount or on focus (the page's observer
// already does), and it only runs for the charge the page is waiting on.
export function usePaymentConfirmationPolling({
  summary,
  returned,
}: Readonly<{ summary: BillingSummaryReadyResponse; returned: PaymentReturn }>): PaymentWait {
  const { tenantId } = useTenant();
  const summaryUpdatedAt = useSummaryUpdatedAt(tenantId);
  const waiting = waitingChargeId(summary, returned, summaryUpdatedAt);
  const windowEnded = useWaitWindow(waiting);

  const query = useQuery({
    ...billingSummaryQueryOptions(tenantId),
    enabled: waiting !== null && !windowEnded,
    refetchInterval: POLL_INTERVAL_MS,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const { refetch } = query;
  // Stable: the Resumo registers it inside its pane descriptor.
  const refresh = useCallback(() => void refetch(), [refetch]);

  return {
    confirming: isConfirmingReturn(summary.openCharge?.id ?? null, returned, summaryUpdatedAt),
    windowEnded,
    refresh,
    refreshing: query.isFetching,
  };
}
