// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUnsavedChangesGuard } from './use-unsaved-changes-guard';

const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function clickEvent(): React.MouseEvent<HTMLAnchorElement> {
  return { preventDefault: vi.fn() } as unknown as React.MouseEvent<HTMLAnchorElement>;
}

function lastBackHandler(setOnBackOverride: ReturnType<typeof vi.fn>): () => void {
  const registered = setOnBackOverride.mock.calls.filter((call: unknown[]) => call[0] !== null);
  const factory = registered.at(-1)![0] as () => () => void;
  return factory();
}

describe('useUnsavedChangesGuard', () => {
  beforeEach(() => push.mockClear());

  it('opens the dialog and does not navigate when a dirty Cancelar is clicked', () => {
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({ isDirty: true, leaveHref: '/dashboard/resources' }),
    );
    const event = clickEvent();
    act(() => result.current.handleCancelClick(event));
    expect(event.preventDefault).toHaveBeenCalled();
    expect(result.current.discardConfirmOpen).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it('leaves the click alone and opens nothing when the form is clean', () => {
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({ isDirty: false, leaveHref: '/dashboard/resources' }),
    );
    const event = clickEvent();
    act(() => result.current.handleCancelClick(event));
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(result.current.discardConfirmOpen).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('requestLeave asks when dirty and navigates when clean (a Cancelar that is a button)', () => {
    const dirty = renderHook(() =>
      useUnsavedChangesGuard({ isDirty: true, leaveHref: '/dashboard/bookings' }),
    );
    act(() => dirty.result.current.requestLeave());
    expect(dirty.result.current.discardConfirmOpen).toBe(true);
    expect(push).not.toHaveBeenCalled();

    const clean = renderHook(() =>
      useUnsavedChangesGuard({ isDirty: false, leaveHref: '/dashboard/bookings' }),
    );
    act(() => clean.result.current.requestLeave());
    expect(clean.result.current.discardConfirmOpen).toBe(false);
    expect(push).toHaveBeenCalledWith('/dashboard/bookings');
  });

  it('closes the dialog and navigates to the leave target on confirm', () => {
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({ isDirty: true, leaveHref: '/dashboard/team' }),
    );
    act(() => result.current.handleCancelClick(clickEvent()));
    act(() => result.current.handleConfirmDiscard());
    expect(result.current.discardConfirmOpen).toBe(false);
    expect(push).toHaveBeenCalledWith('/dashboard/team');
  });

  it('closes the dialog and stays on keep editing', () => {
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({ isDirty: true, leaveHref: '/dashboard/team' }),
    );
    act(() => result.current.handleCancelClick(clickEvent()));
    act(() => result.current.closeDiscardConfirm());
    expect(result.current.discardConfirmOpen).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('prevents beforeunload only while dirty and removes the listener on unmount', () => {
    const { rerender, unmount } = renderHook(
      ({ isDirty }) => useUnsavedChangesGuard({ isDirty, leaveHref: '/x' }),
      { initialProps: { isDirty: false } },
    );
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    rerender({ isDirty: true });
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);

    unmount();
    const afterUnmount = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(afterUnmount);
    expect(afterUnmount.defaultPrevented).toBe(false);
  });

  it('registers the topbar back: dirty opens the dialog, clean navigates', () => {
    const setOnBackOverride = vi.fn();
    const { result, rerender } = renderHook(
      ({ isDirty }) =>
        useUnsavedChangesGuard({ isDirty, leaveHref: '/dashboard/services', setOnBackOverride }),
      { initialProps: { isDirty: true } },
    );
    act(() => lastBackHandler(setOnBackOverride)());
    expect(result.current.discardConfirmOpen).toBe(true);
    expect(push).not.toHaveBeenCalled();

    act(() => result.current.closeDiscardConfirm());
    rerender({ isDirty: false });
    act(() => lastBackHandler(setOnBackOverride)());
    expect(result.current.discardConfirmOpen).toBe(false);
    expect(push).toHaveBeenCalledWith('/dashboard/services');
  });

  it('clears the topbar back on unmount', () => {
    const setOnBackOverride = vi.fn();
    const { unmount } = renderHook(() =>
      useUnsavedChangesGuard({ isDirty: true, leaveHref: '/x', setOnBackOverride }),
    );
    unmount();
    expect(setOnBackOverride).toHaveBeenLastCalledWith(null);
  });

  it('works without a topbar setter', () => {
    const { result } = renderHook(() => useUnsavedChangesGuard({ isDirty: true, leaveHref: '/x' }));
    expect(result.current.discardConfirmOpen).toBe(false);
  });
});
