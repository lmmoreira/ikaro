// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { makeTestQueryClient } from '@/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { billingIdentityKey, useBillingIdentity } from './useBillingIdentity';

const getBillingIdentity = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingIdentity }));
const tenant = vi.hoisted(() => ({ id: 't-1' }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: tenant.id, tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const IDENTITY = { provisioning: false, taxIdType: 'CNPJ', taxId: '12345678000195' };

function wrapperOf(client = makeTestQueryClient()) {
  return ({ children }: { readonly children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
  vi.clearAllMocks();
  tenant.id = 't-1';
  getBillingIdentity.mockResolvedValue(IDENTITY);
});

describe('useBillingIdentity', () => {
  it('does not fetch until the tab has been opened', () => {
    renderHook(() => useBillingIdentity(false), { wrapper: wrapperOf() });

    expect(getBillingIdentity).not.toHaveBeenCalled();
  });

  // The production client is stale after 30 s; the hook overrides it, as the other billing reads do.
  it('reads the identity again even when it was stored a moment ago', async () => {
    const client = makeTestQueryClient();
    client.setQueryData(billingIdentityKey('t-1'), IDENTITY);

    renderHook(() => useBillingIdentity(true), { wrapper: wrapperOf(client) });

    await waitFor(() => expect(getBillingIdentity).toHaveBeenCalledOnce());
  });

  it('keys the read by tenant, so a tenant switch never shows another tenant identity', async () => {
    const client = makeTestQueryClient();
    const { result, rerender } = renderHook(() => useBillingIdentity(true), {
      wrapper: wrapperOf(client),
    });
    await waitFor(() => expect(result.current.data).toEqual(IDENTITY));

    tenant.id = 't-2';
    getBillingIdentity.mockResolvedValue({ provisioning: true });
    rerender();

    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toEqual({ provisioning: true }));
    expect(client.getQueryData(billingIdentityKey('t-1'))).toEqual(IDENTITY);
  });
});
