// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, AuthError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { useSignupSession } from './useSignupSession';

const getSignupSession = vi.hoisted(() => vi.fn());
vi.mock('@/features/platform/api/signup', () => ({ getSignupSession }));

const session = {
  email: 'maria@example.com',
  name: 'Maria',
  trialAvailable: true,
  termsVersion: '2026-11',
};

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return React.createElement(QueryClientProvider, { client: makeTestQueryClient() }, children);
}

beforeEach(() => {
  getSignupSession.mockReset();
});

describe('useSignupSession', () => {
  it('starts loading', () => {
    getSignupSession.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useSignupSession(), { wrapper });

    expect(result.current.status).toBe('loading');
  });

  it('is ready with the session the read returns', async () => {
    getSignupSession.mockResolvedValue(session);

    const { result } = renderHook(() => useSignupSession(), { wrapper });

    await waitFor(() => expect(result.current).toEqual({ status: 'ready', session }));
  });

  it('shows the Google step on a 401 and never retries it', async () => {
    getSignupSession.mockRejectedValue(new AuthError('no session'));

    const { result } = renderHook(() => useSignupSession(), { wrapper });

    await waitFor(() => expect(result.current.status).toBe('google'));
    expect(getSignupSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a 5xx', new ApiError(500, 'Internal server error')],
    ['a network failure', new ApiError(0, 'Network Error')],
    ['a plain error', new Error('boom')],
  ])('shows a retry state, never the Google step, on %s', async (_label, error) => {
    getSignupSession.mockRejectedValue(error);

    const { result } = renderHook(() => useSignupSession(), { wrapper });

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(getSignupSession).toHaveBeenCalledTimes(1);
  });

  it('reads the session again when the retry is used', async () => {
    getSignupSession.mockRejectedValueOnce(new ApiError(500, 'x')).mockResolvedValueOnce(session);

    const { result } = renderHook(() => useSignupSession(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    if (result.current.status === 'error') result.current.retry();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getSignupSession).toHaveBeenCalledTimes(2);
  });
});
