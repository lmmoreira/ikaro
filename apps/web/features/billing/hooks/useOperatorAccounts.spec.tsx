// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test-utils';
import { makeOperatorAccount, makeOperatorAccountsPage } from '../test/operator-test-data';
import {
  OPERATOR_ACCOUNTS_PAGE_SIZE,
  PURGE_POLL_INTERVAL_MS,
  useDeleteTenant,
  useOperatorAccount,
  useOperatorAccountCounts,
  useOperatorAccountWrite,
  useOperatorAccounts,
  usePurgeJobProgress,
  useRetryPurge,
} from './useOperatorAccounts';
import type { BillingOperatorPurgeJobDto } from '@ikaro/types';

const api = vi.hoisted(() => ({
  getOperatorAccounts: vi.fn(),
  writeOperatorAccount: vi.fn(),
  deleteOperatorAccount: vi.fn(),
  retryOperatorPurge: vi.fn(),
}));
vi.mock('@/features/billing/api/operator', () => api);
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const client = makeTestQueryClient();
function wrapper({ children }: { readonly children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
  vi.restoreAllMocks();
  client.clear();
  api.getOperatorAccounts.mockReset();
  api.writeOperatorAccount.mockReset();
  api.deleteOperatorAccount.mockReset();
  api.retryOperatorPurge.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useOperatorAccounts', () => {
  it('reads one page of the filter at the offset, 25 at a time', async () => {
    api.getOperatorAccounts.mockResolvedValue(makeOperatorAccountsPage([makeOperatorAccount()]));

    const { result } = renderHook(() => useOperatorAccounts('SUSPENDED', 50), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.getOperatorAccounts).toHaveBeenCalledWith({
      status: 'SUSPENDED',
      limit: OPERATOR_ACCOUNTS_PAGE_SIZE,
      offset: 50,
    });
  });
});

describe('useOperatorAccountCounts', () => {
  it('asks for a one-row page per status and the unfiltered total', async () => {
    api.getOperatorAccounts.mockImplementation(({ status }: { status?: string }) =>
      Promise.resolve({
        items: [],
        pagination: {
          limit: 1,
          offset: 0,
          total: status === 'SUSPENDED' ? 13 : 112,
          hasMore: false,
        },
      }),
    );

    const { result } = renderHook(() => useOperatorAccountCounts(), { wrapper });

    await waitFor(() => expect(result.current.SUSPENDED).toBe(13));
    expect(result.current.ALL).toBe(112);
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(5);
    expect(api.getOperatorAccounts).toHaveBeenCalledWith({ status: 'ACTIVE', limit: 1, offset: 0 });
  });
});

describe('useOperatorAccount', () => {
  const target = makeOperatorAccount({ tenantId: 'wanted' });

  it('reads one account by its id in a single request, however large the list is', async () => {
    api.getOperatorAccounts.mockResolvedValue({
      items: [target],
      pagination: { limit: 1, offset: 0, total: 1, hasMore: false },
    });

    const { result } = renderHook(() => useOperatorAccount('wanted'), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(target));
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
    expect(api.getOperatorAccounts).toHaveBeenCalledWith({
      tenantId: 'wanted',
      limit: 1,
      offset: 0,
    });
  });

  it('NEGATIVE: answers null for an account the backend does not list', async () => {
    api.getOperatorAccounts.mockResolvedValue({
      items: [],
      pagination: { limit: 1, offset: 0, total: 0, hasMore: false },
    });

    const { result } = renderHook(() => useOperatorAccount('nobody'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
  });

  it('NEGATIVE: never trusts a row cached from the list, it reads the backend', async () => {
    client.setQueryData(
      ['billing', 'operator', 'accounts', 'own-tenant', 'all', 25, 0],
      makeOperatorAccountsPage([makeOperatorAccount({ tenantId: 'wanted', exempt: false })]),
    );
    api.getOperatorAccounts.mockResolvedValue({
      items: [makeOperatorAccount({ tenantId: 'wanted', exempt: true })],
      pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
    });

    const { result } = renderHook(() => useOperatorAccount('wanted'), { wrapper });

    await waitFor(() => expect(result.current.data?.exempt).toBe(true));
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
  });
});

describe('useOperatorAccountWrite', () => {
  it('writes through the API and refreshes the lists and the single account', async () => {
    api.writeOperatorAccount.mockResolvedValue({ ok: true });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useOperatorAccountWrite(), { wrapper });

    await act(() =>
      result.current.mutateAsync({ action: 'suspend', tenantId: 'wanted', reason: 'why' }),
    );

    expect(api.writeOperatorAccount).toHaveBeenCalledWith('suspend', {
      tenantId: 'wanted',
      reason: 'why',
    });
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(['billing', 'operator', 'accounts', 'own-tenant']);
    expect(keys).toContainEqual(['billing', 'operator', 'account', 'own-tenant']);
  });

  it('refreshes after a refusal too: the real state is not the one the page read', async () => {
    api.writeOperatorAccount.mockRejectedValue(new Error('409'));
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useOperatorAccountWrite(), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({ action: 'unsuspend', tenantId: 'wanted', reason: 'why' })
        .catch(() => undefined);
    });

    expect(invalidate).toHaveBeenCalled();
  });
});

const job = (over: Partial<BillingOperatorPurgeJobDto> = {}): BillingOperatorPurgeJobDto => ({
  id: 'job-1',
  status: 'IN_PROGRESS',
  reason: 'OPERATOR',
  requestedAt: '2026-12-14T10:32:00.000Z',
  completedParticipants: 4,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
  ...over,
});

// Resolves the next read to the account carrying `purgeJob`, as a list page or the exact lookup.
const answerWith = (purgeJob: BillingOperatorPurgeJobDto | null) =>
  api.getOperatorAccounts.mockResolvedValue(
    makeOperatorAccountsPage([makeOperatorAccount({ tenantId: 'wanted', purgeJob })]),
  );

describe('polling the list while a purge runs', () => {
  it('reads again every 5 s while a visible row has a job in flight', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerWith(job());
    const { result } = renderHook(() => useOperatorAccounts(undefined, 0), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS + 100));

    expect(api.getOperatorAccounts.mock.calls.length).toBeGreaterThan(1);
  });

  it.each([
    ['no job', null],
    ['a failed job', job({ status: 'FAILED' })],
    ['a completed job', job({ status: 'COMPLETED' })],
  ])('NEGATIVE: does not poll with %s', async (_label, purgeJob) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerWith(purgeJob);
    const { result } = renderHook(() => useOperatorAccounts(undefined, 0), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS * 3));

    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
  });
});

describe('the filter counts while a purge runs', () => {
  const countsPage = { items: [], pagination: { limit: 1, offset: 0, total: 4, hasMore: false } };

  it('read again every 5 s only while told a purge is in flight', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getOperatorAccounts.mockResolvedValue(countsPage);
    const { result } = renderHook(() => useOperatorAccountCounts(true), { wrapper });
    await waitFor(() => expect(result.current.ALL).toBe(4));
    const first = api.getOperatorAccounts.mock.calls.length;

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS + 100));

    expect(api.getOperatorAccounts.mock.calls.length).toBeGreaterThan(first);
  });

  it('NEGATIVE: do not poll when no purge is in flight', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getOperatorAccounts.mockResolvedValue(countsPage);
    const { result } = renderHook(() => useOperatorAccountCounts(false), { wrapper });
    await waitFor(() => expect(result.current.ALL).toBe(4));
    const first = api.getOperatorAccounts.mock.calls.length;

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS * 3));

    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(first);
  });

  it('read once more when the last in-flight purge ends, so the totals it changed settle', async () => {
    api.getOperatorAccounts.mockResolvedValue(countsPage);
    const { result, rerender } = renderHook(
      ({ polling }: { readonly polling: boolean }) => useOperatorAccountCounts(polling),
      { wrapper, initialProps: { polling: true } },
    );
    await waitFor(() => expect(result.current.ALL).toBe(4));
    const before = api.getOperatorAccounts.mock.calls.length;

    rerender({ polling: false });

    await waitFor(() => expect(api.getOperatorAccounts.mock.calls).toHaveLength(before + 5));
  });
});

describe('usePurgeJobProgress', () => {
  it('polls while the named job runs, and stops once it completes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerWith(job());
    const { result } = renderHook(() => usePurgeJobProgress('wanted', 'job-1'), { wrapper });
    await waitFor(() => expect(result.current.data?.purgeJob?.status).toBe('IN_PROGRESS'));

    answerWith(job({ status: 'COMPLETED', completedParticipants: 9 }));
    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS + 100));
    await waitFor(() => expect(result.current.data?.purgeJob?.status).toBe('COMPLETED'));
    const calls = api.getOperatorAccounts.mock.calls.length;

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS * 3));

    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(calls);
  });

  it('stops on a failed job', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerWith(job({ status: 'FAILED' }));
    const { result } = renderHook(() => usePurgeJobProgress('wanted', 'job-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS * 3));

    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
  });

  it('NEGATIVE: never polls for a job that is not the one the link named', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerWith(job({ id: 'another-job' }));
    const { result } = renderHook(() => usePurgeJobProgress('wanted', 'job-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS * 3));

    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
  });

  it('resumes polling when the refresh after a retry shows the job running again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerWith(job({ status: 'FAILED' }));
    api.retryOperatorPurge.mockResolvedValue({ purgeJobId: 'job-1', phase: 'REQUESTED' });
    const progress = renderHook(() => usePurgeJobProgress('wanted', 'job-1'), { wrapper });
    const retry = renderHook(() => useRetryPurge(), { wrapper });
    await waitFor(() => expect(progress.result.current.data?.purgeJob?.status).toBe('FAILED'));

    answerWith(job({ status: 'IN_PROGRESS' }));
    await act(() => retry.result.current.mutateAsync('wanted'));
    await waitFor(() => expect(progress.result.current.data?.purgeJob?.status).toBe('IN_PROGRESS'));
    const calls = api.getOperatorAccounts.mock.calls.length;

    await act(() => vi.advanceTimersByTimeAsync(PURGE_POLL_INTERVAL_MS + 100));

    expect(api.getOperatorAccounts.mock.calls.length).toBeGreaterThan(calls);
  });

  it('keeps the failed job when the refresh after a retry fails (never reports a restart)', async () => {
    answerWith(job({ status: 'FAILED' }));
    api.retryOperatorPurge.mockResolvedValue({ purgeJobId: 'job-1', phase: 'REQUESTED' });
    const progress = renderHook(() => usePurgeJobProgress('wanted', 'job-1'), { wrapper });
    const retry = renderHook(() => useRetryPurge(), { wrapper });
    await waitFor(() => expect(progress.result.current.data?.purgeJob?.status).toBe('FAILED'));

    api.getOperatorAccounts.mockRejectedValue(new Error('network'));
    await act(() => retry.result.current.mutateAsync('wanted'));

    await waitFor(() => expect(api.getOperatorAccounts.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() => expect(progress.result.current.fetchStatus).toBe('idle'));
    expect(progress.result.current.data?.purgeJob?.status).toBe('FAILED');
  });
});

describe('useDeleteTenant', () => {
  it('requests the delete and refreshes the lists and the single account', async () => {
    api.deleteOperatorAccount.mockResolvedValue({ purgeJobId: 'job-1', status: 'REQUESTED' });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeleteTenant(), { wrapper });

    const answer = await act(() =>
      result.current.mutateAsync({ tenantId: 'wanted', reason: 'why', confirmSlug: 'garage-lux' }),
    );

    expect(answer).toEqual({ purgeJobId: 'job-1', status: 'REQUESTED' });
    expect(api.deleteOperatorAccount).toHaveBeenCalledWith({
      tenantId: 'wanted',
      reason: 'why',
      confirmSlug: 'garage-lux',
    });
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(['billing', 'operator', 'accounts', 'own-tenant']);
    expect(keys).toContainEqual(['billing', 'operator', 'account', 'own-tenant']);
    // The page is leaving for the list: nothing is fetched meanwhile.
    expect(invalidate.mock.calls.every(([filters]) => filters?.refetchType === 'none')).toBe(true);
  });

  it('refetches after a refusal: the real state is not the one the page read', async () => {
    api.deleteOperatorAccount.mockRejectedValue(new Error('409'));
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeleteTenant(), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({ tenantId: 'wanted', reason: 'why', confirmSlug: 'x' })
        .catch(() => undefined);
    });

    expect(invalidate).toHaveBeenCalled();
    expect(invalidate.mock.calls.every(([filters]) => filters?.refetchType === 'active')).toBe(
      true,
    );
  });
});
