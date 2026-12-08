// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useShellNavigationGuard,
  useUnsavedChangesGuard,
  type NavigationInterceptor,
  type RegisterNavigationInterceptor,
} from './use-unsaved-changes-guard';

const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function clickEvent() {
  return { preventDefault: vi.fn<() => void>() };
}

function lastBackHandler(setOnBackOverride: ReturnType<typeof vi.fn>): () => void {
  const registered = setOnBackOverride.mock.calls.filter((call: unknown[]) => call[0] !== null);
  return registered.at(-1)![0] as () => void;
}

// A stand-in for the shell's slot: keeps the interceptor the page registered and counts registrations.
function fakeSlot() {
  const slot: { current: NavigationInterceptor | null } = { current: null };
  const unregister = vi.fn(() => {
    slot.current = null;
  });
  const register = vi.fn<RegisterNavigationInterceptor>((interceptor) => {
    slot.current = interceptor;
    return unregister;
  });
  return { slot, register, unregister };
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

  it('closes an open question when the form turns clean', () => {
    const { result, rerender } = renderHook(
      ({ isDirty }) => useUnsavedChangesGuard({ isDirty, leaveHref: '/x' }),
      { initialProps: { isDirty: true } },
    );
    act(() => result.current.requestLeave());
    expect(result.current.discardConfirmOpen).toBe(true);

    rerender({ isDirty: false });

    expect(result.current.discardConfirmOpen).toBe(false);
    expect(push).not.toHaveBeenCalled();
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

  describe('a shell navigation click', () => {
    it('opens the dialog and takes the click over when dirty', () => {
      const { slot, register } = fakeSlot();
      const { result } = renderHook(() =>
        useUnsavedChangesGuard({
          isDirty: true,
          leaveHref: '/dashboard/resources',
          registerNavigationInterceptor: register,
        }),
      );
      let taken = false;
      act(() => {
        taken = slot.current!('/dashboard/schedule');
      });
      expect(taken).toBe(true);
      expect(result.current.discardConfirmOpen).toBe(true);
      expect(push).not.toHaveBeenCalled();
    });

    it('leaves the click alone and opens nothing when clean', () => {
      const { slot, register } = fakeSlot();
      const { result } = renderHook(() =>
        useUnsavedChangesGuard({
          isDirty: false,
          leaveHref: '/dashboard/resources',
          registerNavigationInterceptor: register,
        }),
      );
      let taken = true;
      act(() => {
        taken = slot.current!('/dashboard/schedule');
      });
      expect(taken).toBe(false);
      expect(result.current.discardConfirmOpen).toBe(false);
      expect(push).not.toHaveBeenCalled();
    });

    it('goes to the clicked item on confirm, not to the leave target', () => {
      const { slot, register } = fakeSlot();
      const { result } = renderHook(() =>
        useUnsavedChangesGuard({
          isDirty: true,
          leaveHref: '/dashboard/resources',
          registerNavigationInterceptor: register,
        }),
      );
      act(() => {
        slot.current!('/dashboard/schedule');
      });
      act(() => result.current.handleConfirmDiscard());
      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith('/dashboard/schedule');
      expect(result.current.discardConfirmOpen).toBe(false);
    });

    it('forgets the clicked item on keep editing, so a later Cancelar still goes to the leave target', () => {
      const { slot, register } = fakeSlot();
      const { result } = renderHook(() =>
        useUnsavedChangesGuard({
          isDirty: true,
          leaveHref: '/dashboard/resources',
          registerNavigationInterceptor: register,
        }),
      );
      act(() => {
        slot.current!('/dashboard/schedule');
      });
      act(() => result.current.closeDiscardConfirm());
      act(() => result.current.handleCancelClick(clickEvent()));
      act(() => result.current.handleConfirmDiscard());
      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith('/dashboard/resources');
    });

    it('registers once and unregisters on unmount, however often the dirty flag changes', () => {
      const { slot, register, unregister } = fakeSlot();
      const { rerender, unmount } = renderHook(
        ({ isDirty }) =>
          useUnsavedChangesGuard({
            isDirty,
            leaveHref: '/x',
            registerNavigationInterceptor: register,
          }),
        { initialProps: { isDirty: false } },
      );
      rerender({ isDirty: true });
      rerender({ isDirty: false });
      rerender({ isDirty: true });
      expect(register).toHaveBeenCalledTimes(1);
      // The interceptor reads the current flag, not the one it was registered with.
      let taken = false;
      act(() => {
        taken = slot.current!('/dashboard/team');
      });
      expect(taken).toBe(true);
      unmount();
      expect(unregister).toHaveBeenCalledTimes(1);
    });
  });
});

describe('useShellNavigationGuard (a top-level page)', () => {
  beforeEach(() => push.mockClear());

  it('asks on a dirty shell click and goes to the clicked item on confirm', () => {
    const { slot, register } = fakeSlot();
    const { result } = renderHook(() =>
      useShellNavigationGuard({ isDirty: true, registerNavigationInterceptor: register }),
    );
    act(() => {
      slot.current!('/dashboard/team');
    });
    expect(result.current.discardConfirmOpen).toBe(true);
    expect(push).not.toHaveBeenCalled();
    act(() => result.current.handleConfirmDiscard());
    expect(push).toHaveBeenCalledWith('/dashboard/team');
  });

  it('stays on the page on keep editing', () => {
    const { slot, register } = fakeSlot();
    const { result } = renderHook(() =>
      useShellNavigationGuard({ isDirty: true, registerNavigationInterceptor: register }),
    );
    act(() => {
      slot.current!('/dashboard/team');
    });
    act(() => result.current.closeDiscardConfirm());
    expect(result.current.discardConfirmOpen).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('does not take a click over when clean', () => {
    const { slot, register } = fakeSlot();
    renderHook(() =>
      useShellNavigationGuard({ isDirty: false, registerNavigationInterceptor: register }),
    );
    expect(slot.current!('/dashboard/team')).toBe(false);
  });

  it('keeps the browser prompt while dirty', () => {
    renderHook(() => useShellNavigationGuard({ isDirty: true }));
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe('the browser prompt listener', () => {
  it('exists only while dirty, so a clean page carries none', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { rerender } = renderHook(({ isDirty }) => useShellNavigationGuard({ isDirty }), {
      initialProps: { isDirty: false },
    });
    const beforeUnloadCalls = (spy: typeof add) =>
      spy.mock.calls.filter((call) => call[0] === 'beforeunload').length;
    expect(beforeUnloadCalls(add)).toBe(0);
    rerender({ isDirty: true });
    expect(beforeUnloadCalls(add)).toBe(1);
    rerender({ isDirty: false });
    expect(beforeUnloadCalls(remove)).toBe(1);
    add.mockRestore();
    remove.mockRestore();
  });
});
