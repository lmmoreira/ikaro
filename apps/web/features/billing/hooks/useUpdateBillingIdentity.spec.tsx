// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { makeTestQueryClient } from '@/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { billingIdentityKey } from './useBillingIdentity';
import { useUpdateBillingIdentity } from './useUpdateBillingIdentity';

const updateBillingIdentity = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ updateBillingIdentity }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const SAVED = { provisioning: false, legalName: 'Novo Nome' };

function setup() {
  const client = makeTestQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { readonly children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { client, invalidate, ...renderHook(() => useUpdateBillingIdentity(), { wrapper }) };
}

beforeEach(() => vi.clearAllMocks());

describe('useUpdateBillingIdentity', () => {
  it('writes the saved identity into the cache and invalidates the summary and the charges', async () => {
    updateBillingIdentity.mockResolvedValue(SAVED);
    const { client, invalidate, result } = setup();

    await act(() => result.current.mutateAsync({ legalName: 'Novo Nome' }));

    expect(updateBillingIdentity.mock.calls[0]?.[0]).toEqual({ legalName: 'Novo Nome' });
    expect(client.getQueryData(billingIdentityKey('t-1'))).toEqual(SAVED);
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(['billing', 'summary', 't-1']);
    expect(keys).toContainEqual(['billing', 'charges', 't-1']);
  });

  it('touches neither the cache nor the summary when the save is refused', async () => {
    updateBillingIdentity.mockRejectedValue(new Error('refused'));
    const { client, invalidate, result } = setup();

    await act(async () => {
      await result.current.mutateAsync({ taxId: '1' }).catch(() => undefined);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(client.getQueryData(billingIdentityKey('t-1'))).toBeUndefined();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('cancels an identity read in flight so it cannot bring back the old identity', async () => {
    updateBillingIdentity.mockResolvedValue(SAVED);
    const { client, result } = setup();
    const cancel = vi.spyOn(client, 'cancelQueries');

    await act(() => result.current.mutateAsync({ legalName: 'Novo Nome' }));

    expect(cancel).toHaveBeenCalledWith({ queryKey: ['billing', 'identity', 't-1'] });
  });
});
