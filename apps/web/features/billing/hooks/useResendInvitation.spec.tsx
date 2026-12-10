// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, AuthError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { useResendInvitation } from './useResendInvitation';

const resendSignupInvitation = vi.hoisted(() => vi.fn());
vi.mock('@/features/platform/api/signup', () => ({ resendSignupInvitation }));

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return React.createElement(QueryClientProvider, { client: makeTestQueryClient() }, children);
}

beforeEach(() => {
  resendSignupInvitation.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

async function resendOnce(result: { current: ReturnType<typeof useResendInvitation> }) {
  act(() => result.current.resend());
  await waitFor(() => expect(result.current.outcome.kind).not.toBe('idle'));
}

describe('useResendInvitation', () => {
  it('starts idle and not ready: nothing is read as ready before an answer says so', () => {
    const { result } = renderHook(() => useResendInvitation(), { wrapper });

    expect(result.current.outcome).toEqual({ kind: 'idle' });
    expect(result.current.ready).toBe(false);
    expect(result.current.cooldownSeconds).toBe(0);
  });

  it('is ready only when the answer says ready: true, and starts the 60 s cooldown', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: true, ready: true });

    const { result } = renderHook(() => useResendInvitation(), { wrapper });
    await resendOnce(result);

    expect(result.current.outcome).toEqual({ kind: 'sent' });
    expect(result.current.ready).toBe(true);
    expect(result.current.cooldownSeconds).toBe(60);
  });

  it('says pending, not sent, while the first manager does not exist yet (sent: false, ready: false)', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: false, ready: false });

    const { result } = renderHook(() => useResendInvitation(), { wrapper });
    await resendOnce(result);

    expect(result.current.outcome).toEqual({ kind: 'pending' });
    expect(result.current.ready).toBe(false);
    expect(result.current.cooldownSeconds).toBe(60);
  });

  it('says already active, not sent, once the manager has signed in (sent: false, ready: true)', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: false, ready: true });

    const { result } = renderHook(() => useResendInvitation(), { wrapper });
    await resendOnce(result);

    expect(result.current.outcome).toEqual({ kind: 'already-active' });
    expect(result.current.ready).toBe(true);
    expect(result.current.cooldownSeconds).toBe(0);
  });

  it('says sent only when the invitation was queued (sent: true)', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: true, ready: true });

    const { result } = renderHook(() => useResendInvitation(), { wrapper });
    await resendOnce(result);

    expect(result.current.outcome).toEqual({ kind: 'sent' });
  });

  it.each([
    ['a 401', new AuthError('expired'), { kind: 'unauthorized' }],
    ['a 429', new ApiError(429, 'slow', {}, 30), { kind: 'rate-limited', retryAfterSeconds: 30 }],
    ['a network failure', new ApiError(0, 'Network Error'), { kind: 'failed' }],
    ['a 5xx', new ApiError(500, 'x'), { kind: 'failed' }],
  ])('never reads %s as ready', async (_label, error, expected) => {
    resendSignupInvitation.mockRejectedValue(error);
    const { result } = renderHook(() => useResendInvitation(), { wrapper });

    act(() => result.current.resend());

    await waitFor(() => expect(result.current.outcome).toEqual(expected));
    expect(result.current.ready).toBe(false);
  });

  it('keeps a ready answer when a later resend fails: the manager does not stop existing', async () => {
    resendSignupInvitation.mockResolvedValueOnce({ sent: true, ready: true });
    const { result } = renderHook(() => useResendInvitation(), { wrapper });
    await resendOnce(result);
    expect(result.current.ready).toBe(true);

    resendSignupInvitation.mockRejectedValue(new ApiError(429, 'slow', {}, 30));
    act(() => result.current.resend());

    await waitFor(() => expect(result.current.outcome.kind).toBe('rate-limited'));
    expect(result.current.ready).toBe(true);
  });

  it('counts the cooldown down once a second', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resendSignupInvitation.mockResolvedValue({ sent: true, ready: true });
    const { result } = renderHook(() => useResendInvitation(), { wrapper });
    await resendOnce(result);

    for (let second = 0; second < 3; second += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }

    expect(result.current.cooldownSeconds).toBe(57);
  });
});
