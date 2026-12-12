// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test-utils';
import { makeOperatorAccount, makeOperatorAccountsPage } from '../test/operator-test-data';
import {
  OPERATOR_ACCOUNTS_PAGE_SIZE,
  useOperatorAccount,
  useOperatorAccountCounts,
  useOperatorAccountWrite,
  useOperatorAccounts,
} from './useOperatorAccounts';

const api = vi.hoisted(() => ({ getOperatorAccounts: vi.fn(), writeOperatorAccount: vi.fn() }));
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

  it('finds the account on a later page of the list', async () => {
    api.getOperatorAccounts
      .mockResolvedValueOnce({
        items: [makeOperatorAccount()],
        pagination: { limit: 100, offset: 0, total: 150, hasMore: true },
      })
      .mockResolvedValueOnce({
        items: [target],
        pagination: { limit: 100, offset: 100, total: 150, hasMore: false },
      });

    const { result } = renderHook(() => useOperatorAccount('wanted'), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(target));
    expect(api.getOperatorAccounts).toHaveBeenLastCalledWith({ limit: 100, offset: 100 });
  });

  it('NEGATIVE: answers null for an account that is not in the list, and stops there', async () => {
    api.getOperatorAccounts.mockResolvedValue({
      items: [makeOperatorAccount()],
      pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
    });

    const { result } = renderHook(() => useOperatorAccount('nobody'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
  });

  it('NEGATIVE: gives up after 20 pages when the list never ends', async () => {
    api.getOperatorAccounts.mockResolvedValue({
      items: [makeOperatorAccount()],
      pagination: { limit: 100, offset: 0, total: 99999, hasMore: true },
    });

    const { result } = renderHook(() => useOperatorAccount('nobody'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(20);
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
