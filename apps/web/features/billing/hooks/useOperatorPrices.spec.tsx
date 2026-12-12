// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test-utils';
import {
  useAdjustApply,
  useAdjustPreview,
  useCreatePrice,
  useHidePrice,
  useOperatorPrices,
  useScheduleApply,
  useSchedulePreview,
} from './useOperatorPrices';

const api = vi.hoisted(() => ({
  getOperatorPrices: vi.fn(),
  previewOperatorAdjust: vi.fn(),
  applyOperatorAdjust: vi.fn(),
  previewOperatorSchedule: vi.fn(),
  applyOperatorSchedule: vi.fn(),
  createOperatorPrice: vi.fn(),
  hideOperatorPrice: vi.fn(),
}));
vi.mock('@/features/billing/api/operator', () => api);
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

// The six write hooks differ only in their body type; the spec feeds all of them one opaque body.
type AnyWrite = { mutateAsync: (body: never) => Promise<unknown> };

const client = makeTestQueryClient();
function wrapper({ children }: { readonly children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
  vi.restoreAllMocks();
  client.clear();
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({});
});

describe('useOperatorPrices', () => {
  it('reads one country, keyed by the session tenant', async () => {
    const { result } = renderHook(() => useOperatorPrices('US'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.getOperatorPrices).toHaveBeenCalledWith('US');
    expect(
      client
        .getQueryCache()
        .find({ queryKey: ['billing', 'operator', 'prices', 'own-tenant', 'US'] }),
    ).toBeDefined();
  });
});

describe('price writes', () => {
  const body = { reason: 'x' } as never;

  // React Query hands the mutation function a second argument; the API function must see only the body.
  it.each([
    ['useAdjustPreview', useAdjustPreview, 'previewOperatorAdjust'],
    ['useAdjustApply', useAdjustApply, 'applyOperatorAdjust'],
    ['useSchedulePreview', useSchedulePreview, 'previewOperatorSchedule'],
    ['useScheduleApply', useScheduleApply, 'applyOperatorSchedule'],
    ['useCreatePrice', useCreatePrice, 'createOperatorPrice'],
    ['useHidePrice', useHidePrice, 'hideOperatorPrice'],
  ] as const)('%s calls its API function with the body alone', async (_name, hook, fn) => {
    const { result } = renderHook(() => hook() as AnyWrite, { wrapper });

    await act(() => result.current.mutateAsync(body));

    expect(api[fn]).toHaveBeenCalledTimes(1);
    expect(api[fn].mock.calls[0]).toEqual([body]);
  });

  it.each([
    ['useAdjustApply', useAdjustApply],
    ['useScheduleApply', useScheduleApply],
    ['useCreatePrice', useCreatePrice],
    ['useHidePrice', useHidePrice],
  ] as const)('%s refreshes every country list afterwards', async (_name, hook) => {
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => hook() as AnyWrite, { wrapper });

    await act(() => result.current.mutateAsync(body));

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['billing', 'operator', 'prices', 'own-tenant'],
    });
  });

  it('NEGATIVE: a preview saves and sends nothing, so it refreshes nothing', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useAdjustPreview(), { wrapper });

    await act(() => result.current.mutateAsync(body));

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('refreshes after a refusal too: the prices may have moved under the page', async () => {
    api.applyOperatorAdjust.mockRejectedValue(new Error('409'));
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useAdjustApply(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(body).catch(() => undefined);
    });

    expect(invalidate).toHaveBeenCalled();
  });
});
