// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { useCreateTenantSignup } from './useCreateTenantSignup';

const createTenantSignup = vi.hoisted(() => vi.fn());
vi.mock('@/features/platform/api/signup', () => ({ createTenantSignup }));

const body = {
  businessName: 'Lavacar',
  slug: 'lavacar',
  countryCode: 'BR',
  taxId: '12345678000190',
  acceptedTermsVersion: '2026-11',
  turnstileToken: 'tok',
};

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return React.createElement(QueryClientProvider, { client: makeTestQueryClient() }, children);
}

beforeEach(() => {
  createTenantSignup.mockReset();
});

describe('useCreateTenantSignup', () => {
  it('posts the body and resolves with the created tenant', async () => {
    createTenantSignup.mockResolvedValue({ tenantSlug: 'lavacar', nextPath: '/x' });

    const { result } = renderHook(() => useCreateTenantSignup(), { wrapper });
    let created: unknown;
    await act(async () => {
      created = await result.current.mutateAsync(body);
    });

    expect(created).toEqual({ tenantSlug: 'lavacar', nextPath: '/x' });
    expect(createTenantSignup.mock.calls[0]?.[0]).toEqual(body);
  });

  it('never repeats a failed attempt on its own: the token is single-use', async () => {
    createTenantSignup.mockRejectedValue(new ApiError(500, 'x'));

    const { result } = renderHook(() => useCreateTenantSignup(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(body).catch(() => undefined);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(createTenantSignup).toHaveBeenCalledTimes(1);
  });
});
