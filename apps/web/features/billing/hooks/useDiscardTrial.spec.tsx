// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { makeBillingSummary } from '../test/billing-test-data';
import { useBillingSummary } from './useBillingSummary';
import { useDiscardTrial } from './useDiscardTrial';

const api = vi.hoisted(() => ({ discardTrial: vi.fn(), getBillingSummary: vi.fn() }));
vi.mock('@/features/billing/api/billing', () => api);
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const SUMMARY_KEY = ['billing', 'summary', 't-1'];
const CHARGES_KEY = ['billing', 'charges', 't-1'];

let client: QueryClient;

// The discard page keeps a summary observer mounted next to the mutation, so the hook is rendered with
// one: that is the case the "no request after the 200" guarantee has to survive.
function setup() {
  client = makeTestQueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return renderHook(() => ({ discard: useDiscardTrial(), summary: useBillingSummary() }), {
    wrapper,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getBillingSummary.mockResolvedValue(makeBillingSummary());
});

describe('useDiscardTrial', () => {
  it('posts the typed slug once and resolves with the answer', async () => {
    api.discardTrial.mockResolvedValue({ purgeAt: '2026-12-23T14:30:00.000Z' });
    const { result } = setup();
    await waitFor(() => expect(result.current.summary.isSuccess).toBe(true));

    let answer: unknown;
    await act(async () => {
      answer = await result.current.discard.mutateAsync('lavacar');
    });

    expect(api.discardTrial).toHaveBeenCalledOnce();
    expect(api.discardTrial).toHaveBeenCalledWith('lavacar');
    expect(answer).toEqual({ purgeAt: '2026-12-23T14:30:00.000Z' });
  });

  // The negative guarantee of the story: the page ends on a message built from the 200 itself and never
  // reads the summary again, even with an observer mounted when the call settles.
  it('reads no summary after the 200, with an observer mounted, and marks the reads stale', async () => {
    api.discardTrial.mockResolvedValue({ purgeAt: '2026-12-23T14:30:00.000Z' });
    const { result } = setup();
    client.setQueryData(CHARGES_KEY, { items: [], nextCursor: null });
    await waitFor(() => expect(result.current.summary.isSuccess).toBe(true));
    expect(api.getBillingSummary).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(CHARGES_KEY)?.isInvalidated).toBe(false);

    await act(async () => {
      await result.current.discard.mutateAsync('lavacar');
    });

    expect(api.getBillingSummary).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(SUMMARY_KEY)?.isInvalidated).toBe(true);
    expect(client.getQueryState(CHARGES_KEY)?.isInvalidated).toBe(true);
  });

  it('reads the summary again after a refusal, because the real state may differ from the page read', async () => {
    api.discardTrial.mockRejectedValue(
      new ApiError(409, 'x', { code: 'BILLING_PURGE_IN_PROGRESS' }),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.summary.isSuccess).toBe(true));

    await act(async () => {
      await expect(result.current.discard.mutateAsync('lavacar')).rejects.toBeInstanceOf(ApiError);
    });

    await waitFor(() => expect(api.getBillingSummary).toHaveBeenCalledTimes(2));
  });
});
