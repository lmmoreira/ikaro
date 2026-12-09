// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { useSlugAvailability } from './useSlugAvailability';

const getSlugAvailability = vi.hoisted(() => vi.fn());
vi.mock('@/features/platform/api/signup', () => ({ getSlugAvailability }));

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return React.createElement(QueryClientProvider, { client: makeTestQueryClient() }, children);
}

async function settle(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  getSlugAvailability.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useSlugAvailability', () => {
  it('is idle for an empty slug and makes no request', async () => {
    const { result } = renderHook(() => useSlugAvailability('  '), { wrapper });

    await settle(1000);

    expect(result.current.check.status).toBe('idle');
    expect(getSlugAvailability).not.toHaveBeenCalled();
  });

  it('waits about 400 ms after the last keystroke before it asks', async () => {
    getSlugAvailability.mockResolvedValue({ status: 'available' });

    const { result, rerender } = renderHook(({ slug }) => useSlugAvailability(slug), {
      wrapper,
      initialProps: { slug: '' },
    });
    rerender({ slug: 'lav' });
    await settle(300);
    rerender({ slug: 'lavacar' });
    await settle(300);

    expect(getSlugAvailability).not.toHaveBeenCalled();
    expect(result.current.check.status).toBe('checking');

    await settle(200);
    await waitFor(() => expect(result.current.check.status).toBe('available'));
    expect(getSlugAvailability).toHaveBeenCalledTimes(1);
    expect(getSlugAvailability).toHaveBeenCalledWith('lavacar');
  });

  it.each([['taken'], ['reserved']])('reads the backend verdict %s', async (status) => {
    getSlugAvailability.mockImplementation(async (slug: string) =>
      slug === 'lavacar' ? { status } : { status: 'taken' },
    );

    const { result } = renderHook(() => useSlugAvailability('lavacar'), { wrapper });
    await settle(500);

    await waitFor(() => expect(result.current.check.status).toBe(status));
  });

  it('carries the reason of an invalid slug', async () => {
    getSlugAvailability.mockResolvedValue({ status: 'invalid', reason: 'TOO_SHORT' });

    const { result } = renderHook(() => useSlugAvailability('ab'), { wrapper });
    await settle(500);

    await waitFor(() =>
      expect(result.current.check).toEqual({ status: 'invalid', reason: 'TOO_SHORT' }),
    );
  });

  it('offers at most three suggestions, and only the ones the backend reported free', async () => {
    getSlugAvailability.mockImplementation(async (slug: string) => {
      if (slug === 'lavacar') return { status: 'taken' };
      return slug === 'lavacar-br' ? { status: 'taken' } : { status: 'available' };
    });

    const { result } = renderHook(() => useSlugAvailability('lavacar'), { wrapper });
    await settle(500);

    await waitFor(() => expect(result.current.suggestions).toEqual(['lavacar-1', 'lavacar-app']));
    expect(getSlugAvailability).toHaveBeenCalledWith('lavacar-br');
  });

  it('offers no suggestions while the slug is available', async () => {
    getSlugAvailability.mockResolvedValue({ status: 'available' });

    const { result } = renderHook(() => useSlugAvailability('lavacar'), { wrapper });
    await settle(500);

    await waitFor(() => expect(result.current.check.status).toBe('available'));
    expect(result.current.suggestions).toEqual([]);
  });

  it('pauses the checks for Retry-After seconds after a 429, then resumes', async () => {
    getSlugAvailability
      .mockRejectedValueOnce(new ApiError(429, 'slow', {}, 5))
      .mockResolvedValue({ status: 'available' });

    const { result } = renderHook(() => useSlugAvailability('lavacar'), { wrapper });
    await settle(500);
    await waitFor(() => expect(result.current.check.status).toBe('paused'));

    await settle(5000);

    await waitFor(() => expect(result.current.check.status).toBe('available'));
    expect(getSlugAvailability).toHaveBeenCalledTimes(2);
  });

  it('reports a failed check as an error state, not as a verdict', async () => {
    getSlugAvailability.mockRejectedValue(new ApiError(500, 'x'));

    const { result } = renderHook(() => useSlugAvailability('lavacar'), { wrapper });
    await settle(500);

    await waitFor(() => expect(result.current.check.status).toBe('error'));
  });
});
