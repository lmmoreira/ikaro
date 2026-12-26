import { useEffect, useRef } from 'react';
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { BillingOperatorAccountDto, TenantAccessStatus } from '@ikaro/types';
import {
  deleteOperatorAccount,
  getOperatorAccounts,
  retryOperatorPurge,
  writeOperatorAccount,
  type OperatorAccountAction,
  type OperatorAccountWrite,
} from '@/features/billing/api/operator';
import { useTenant } from '@/providers/tenant-provider';
import { isPurgeJobInFlight } from '../model/purge-job-state';

export const OPERATOR_ACCOUNTS_PAGE_SIZE = 25;

// How often a screen reads again while a purge job is in flight (as the payment confirmation polling).
export const PURGE_POLL_INTERVAL_MS = 5_000;

// The owner's account reads. The tenant of the SESSION is part of every key (so a switch of tenant
// never shows another's rows), and the page is never cached: an account changes outside this page (a
// payment, the sweep), so each visit reads it again.
export function operatorAccountsKey(
  tenantId: string,
  status: TenantAccessStatus | undefined,
  offset: number,
  limit = OPERATOR_ACCOUNTS_PAGE_SIZE,
): readonly unknown[] {
  return ['billing', 'operator', 'accounts', tenantId, status ?? 'all', limit, offset];
}

const ACCOUNTS_PREFIX = (tenantId: string) =>
  ['billing', 'operator', 'accounts', tenantId] as const;

export function useOperatorAccounts(status: TenantAccessStatus | undefined, offset: number) {
  const { tenantId } = useTenant();
  return useQuery(
    queryOptions({
      queryKey: operatorAccountsKey(tenantId, status, offset),
      queryFn: () => getOperatorAccounts({ status, limit: OPERATOR_ACCOUNTS_PAGE_SIZE, offset }),
      staleTime: 0,
      // The filter chips and the pagination keep the previous page on screen while the next loads.
      placeholderData: keepPreviousData,
      // Reads again only while a visible row has a job in flight, so an idle list costs nothing.
      refetchInterval: (query) =>
        query.state.data?.items.some((item) => isPurgeJobInFlight(item.purgeJob))
          ? PURGE_POLL_INTERVAL_MS
          : false,
    }),
  );
}

export const ACCOUNT_FILTERS = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'] as const;

// The count on each filter chip: the total of a one-row page per status (the list has no counts of its
// own), plus the unfiltered total. Five small reads, refreshed with the list after a write.
export function useOperatorAccountCounts(
  polling = false,
): Readonly<Record<'ALL' | TenantAccessStatus, number | undefined>> {
  const { tenantId } = useTenant();
  const results = useQueries({
    queries: [undefined, ...ACCOUNT_FILTERS].map((status) => ({
      queryKey: ['billing', 'operator', 'accounts', tenantId, 'count', status ?? 'all'],
      queryFn: () => getOperatorAccounts({ status, limit: 1, offset: 0 }),
      staleTime: 0,
      // Follows the list while a purge is in flight: the one that finishes leaves every total.
      refetchInterval: polling ? PURGE_POLL_INTERVAL_MS : false,
      select: (data: { pagination: { total: number } }) => data.pagination.total,
    })),
  });
  // The interval stops with the last in-flight job, so one read more settles the totals it just changed.
  const wasPolling = useRef(polling);
  useEffect(() => {
    if (wasPolling.current && !polling) results.forEach((r) => void r.refetch());
    wasPolling.current = polling;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `results` is a new array every render
  }, [polling]);
  const [all, trialing, active, pastDue, suspended] = results.map((r) => r.data);
  return {
    ALL: all,
    TRIALING: trialing,
    ACTIVE: active,
    PAST_DUE: pastDue,
    SUSPENDED: suspended,
  };
}

// An action page needs the account it acts on (its name, status and dates), read by its id: one
// request, whatever the size of the list. Never from a cached list page: the page states what it is
// about to change (a status, the direction of the exempt flag), and a row kept from before a write, or
// from before a `409`, would state, and post, the wrong thing. An id the backend does not list is
// reported as not found.
async function findAccount(accountId: string): Promise<BillingOperatorAccountDto | null> {
  const { items } = await getOperatorAccounts({ tenantId: accountId, limit: 1, offset: 0 });
  return items.find((item) => item.tenantId === accountId) ?? null;
}

export function useOperatorAccount(accountId: string) {
  const { tenantId } = useTenant();
  return useQuery({
    queryKey: ['billing', 'operator', 'account', tenantId, accountId],
    queryFn: () => findAccount(accountId),
    staleTime: 0,
    gcTime: 0,
  });
}

// The purge page (UC-149): the same exact read, repeated while the job the link named is in flight and
// stopped on `COMPLETED` or `FAILED`. A job that is not the one named never keeps it polling.
export function usePurgeJobProgress(accountId: string, expectedJobId: string) {
  const { tenantId } = useTenant();
  return useQuery({
    queryKey: ['billing', 'operator', 'account', tenantId, accountId],
    queryFn: () => findAccount(accountId),
    staleTime: 0,
    gcTime: 0,
    refetchInterval: (query) => {
      const job = query.state.data?.purgeJob;
      return job?.id === expectedJobId && isPurgeJobInFlight(job) ? PURGE_POLL_INTERVAL_MS : false;
    },
  });
}

export interface OperatorAccountMutation extends OperatorAccountWrite {
  readonly action: OperatorAccountAction;
}

// A write refreshes every list page and the single-account read: the next screen shows the new state.
export function useOperatorAccountWrite() {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  return useMutation({
    mutationFn: ({ action, ...write }: OperatorAccountMutation) =>
      writeOperatorAccount(action, write),
    // Also after a refusal: a `409` means the real state is not the one the page read.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ACCOUNTS_PREFIX(tenantId) }),
        queryClient.invalidateQueries({
          queryKey: ['billing', 'operator', 'account', tenantId],
        }),
      ]),
  });
}

// `refetch: false` only marks the reads stale: a success that leaves the page at once (the delete, which
// goes to the list) must not redraw the page it is leaving with the account's new state first.
function useRefreshAccounts(): (refetch: boolean) => Promise<unknown> {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  return (refetch) => {
    const refetchType = refetch ? 'active' : 'none';
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ACCOUNTS_PREFIX(tenantId), refetchType }),
      queryClient.invalidateQueries({
        queryKey: ['billing', 'operator', 'account', tenantId],
        refetchType,
      }),
    ]);
  };
}

export interface OperatorDeleteMutation {
  readonly tenantId: string;
  readonly reason: string;
  readonly confirmSlug: string;
}

// "Excluir definitivamente" (UC-147). After a refusal the real state is not the one the page read, so
// the reads are fetched again and the page flips to the refusal; after the `202` they are only marked
// stale, and the list the page goes to reads them fresh.
export function useDeleteTenant() {
  const refresh = useRefreshAccounts();
  return useMutation({
    mutationFn: (request: OperatorDeleteMutation) => deleteOperatorAccount(request),
    onSettled: (_answer, error) => refresh(error !== null),
  });
}

// "Tentar novamente" on the purge page (UC-149). The refetch that follows shows the restarted job; the
// message of the page comes from the `202`, never from that read.
export function useRetryPurge() {
  const refresh = useRefreshAccounts();
  return useMutation({
    mutationFn: (tenantId: string) => retryOperatorPurge(tenantId),
    onSettled: () => refresh(true),
  });
}
