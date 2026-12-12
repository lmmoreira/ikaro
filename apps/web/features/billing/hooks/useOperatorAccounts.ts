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
  getOperatorAccounts,
  writeOperatorAccount,
  type OperatorAccountAction,
  type OperatorAccountWrite,
} from '@/features/billing/api/operator';
import { useTenant } from '@/providers/tenant-provider';

export const OPERATOR_ACCOUNTS_PAGE_SIZE = 25;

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
    }),
  );
}

export const ACCOUNT_FILTERS = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'] as const;

// The count on each filter chip: the total of a one-row page per status (the list has no counts of its
// own), plus the unfiltered total. Five small reads, refreshed with the list after a write.
export function useOperatorAccountCounts(): Readonly<
  Record<'ALL' | TenantAccessStatus, number | undefined>
> {
  const { tenantId } = useTenant();
  const results = useQueries({
    queries: [undefined, ...ACCOUNT_FILTERS].map((status) => ({
      queryKey: ['billing', 'operator', 'accounts', tenantId, 'count', status ?? 'all'],
      queryFn: () => getOperatorAccounts({ status, limit: 1, offset: 0 }),
      staleTime: 0,
      select: (data: { pagination: { total: number } }) => data.pagination.total,
    })),
  });
  const [all, trialing, active, pastDue, suspended] = results.map((r) => r.data);
  return {
    ALL: all,
    TRIALING: trialing,
    ACTIVE: active,
    PAST_DUE: pastDue,
    SUSPENDED: suspended,
  };
}

// An action page needs the account it acts on (its name, status and dates). There is no read of one
// account, so it is read from the list 100 at a time. Never from a cached list page: the page states
// what it is about to change (a status, the direction of the exempt flag), and a row kept from before
// a write, or from before a `409`, would state, and post, the wrong thing. A bounded number of pages:
// a tenant that is not found in them is reported as such.
const LOOKUP_PAGE_SIZE = 100;
const LOOKUP_MAX_PAGES = 20;

async function findAccount(accountId: string): Promise<BillingOperatorAccountDto | null> {
  for (let page = 0; page < LOOKUP_MAX_PAGES; page++) {
    const { items, pagination } = await getOperatorAccounts({
      limit: LOOKUP_PAGE_SIZE,
      offset: page * LOOKUP_PAGE_SIZE,
    });
    const found = items.find((item) => item.tenantId === accountId);
    if (found) return found;
    if (!pagination.hasMore) return null;
  }
  return null;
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
