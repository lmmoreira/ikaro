// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test-utils';
import { makeBillingSummary } from '../test/billing-test-data';
import { useFirstFreshSummary } from './useFirstFreshSummary';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingSummary }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

let client: QueryClient;

function setup(cached?: ReturnType<typeof makeBillingSummary>) {
  client = makeTestQueryClient();
  if (cached !== undefined) client.setQueryData(['billing', 'summary', 't-1'], cached);
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return renderHook(() => useFirstFreshSummary(), { wrapper });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useFirstFreshSummary', () => {
  it('waits for the read taken after the page opened, ignoring an older cached one', async () => {
    getBillingSummary.mockResolvedValue(makeBillingSummary({ status: 'PAST_DUE' }));
    const { result } = setup(makeBillingSummary({ status: 'ACTIVE' }));

    expect(result.current.summary).toBeUndefined();
    await waitFor(() => expect(result.current.summary).toBeDefined());
    expect(result.current.summary).toMatchObject({ status: 'PAST_DUE' });
  });

  it('reports a failed read as an error with no summary, so the page shows a retry', async () => {
    getBillingSummary.mockRejectedValue(new Error('down'));
    const { result } = setup(makeBillingSummary());

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.summary).toBeUndefined();
  });
});
