import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

// Registers the handler the shell's back button calls, or clears it with null. The handler itself
// is passed, never a factory: a shell whose setter is a React state setter adapts it (see
// `useDashboardLeaveGuard`), so this contract reads the same everywhere.
export type OnBackOverrideSetter = (handler: (() => void) | null) => void;

// What the shell asks a page when one of its navigation items is clicked: true means the page took
// the navigation over (it asks first) and the click must not go through.
export type NavigationInterceptor = (href: string) => boolean;

// Registers an interceptor and returns the function that removes it. The shell owns the slot, so
// the core imports no shell: a shell that has one passes its `register` in.
export type RegisterNavigationInterceptor = (interceptor: NavigationInterceptor) => () => void;

export interface ShellNavigationGuardOptions {
  readonly isDirty: boolean;
  readonly registerNavigationInterceptor?: RegisterNavigationInterceptor;
}

export interface ShellNavigationGuard {
  readonly discardConfirmOpen: boolean;
  readonly closeDiscardConfirm: () => void;
  readonly handleConfirmDiscard: () => void;
}

export interface UnsavedChangesGuardOptions extends ShellNavigationGuardOptions {
  readonly leaveHref: string;
  // The shell's topbar-back registration. A shell without one omits it and only the Cancelar click,
  // the shell navigation and the browser prompt are guarded.
  readonly setOnBackOverride?: OnBackOverrideSetter;
}

export interface UnsavedChangesGuard extends ShellNavigationGuard {
  // For a Cancelar that is a link: cancels the navigation and asks when dirty, otherwise lets it go.
  readonly handleCancelClick: (
    event: Pick<React.MouseEvent<HTMLAnchorElement>, 'preventDefault'>,
  ) => void;
  // For a Cancelar that is a button (no link to follow): asks when dirty, otherwise navigates.
  readonly requestLeave: () => void;
}

// The browser's own prompt on a reload or close. The listener exists only while there is something
// to lose, so a clean page carries none.
export function useBeforeUnloadPrompt(isDirty: boolean): void {
  useEffect(() => {
    if (!isDirty) return undefined;
    function handleBeforeUnload(event: BeforeUnloadEvent): void {
      event.preventDefault();
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);
}

function useTopbarBackGuard(
  requestLeave: () => void,
  setOnBackOverride: OnBackOverrideSetter | undefined,
): void {
  useEffect(() => {
    setOnBackOverride?.(requestLeave);
    return () => setOnBackOverride?.(null);
  }, [requestLeave, setOnBackOverride]);
}

interface DiscardConfirmation {
  readonly open: boolean;
  // Where a confirmed discard goes when the leave came from a shell item; null for a Cancelar.
  readonly href: string | null;
  readonly ask: (href: string | null) => void;
  readonly close: () => void;
}

function useDiscardConfirmation(isDirty: boolean): DiscardConfirmation {
  const [state, setState] = useState<{ open: boolean; href: string | null }>({
    open: false,
    href: null,
  });
  const ask = useCallback((href: string | null) => setState({ open: true, href }), []);
  const close = useCallback(
    () => setState((current) => (current.open ? { open: false, href: null } : current)),
    [],
  );
  // Nothing left to lose (the save finished while the question was open): the question goes too.
  // Adjusted while rendering, not in an effect, so the dialog never paints over a finished save.
  if (!isDirty && state.open) setState({ open: false, href: null });
  return { ...state, ask, close };
}

// Registers one interceptor for the page's lifetime. The dirty flag is read through a ref when a
// click arrives, so typing re-registers nothing. The ref is written in a layout effect: a passive
// one can run after the browser dispatches a click that follows a non-discrete update (a resolved
// query), and that click would read the previous value.
function useShellInterception(
  isDirty: boolean,
  ask: (href: string) => void,
  register: RegisterNavigationInterceptor | undefined,
): void {
  const dirtyRef = useRef(isDirty);
  useLayoutEffect(() => {
    dirtyRef.current = isDirty;
  }, [isDirty]);
  useEffect(() => {
    return register?.((href) => {
      if (!dirtyRef.current) return false;
      ask(href);
      return true;
    });
  }, [register, ask]);
}

// Unsaved-changes guard for a top-level page with no Cancelar and no leave target (Settings,
// Billing): a Sidebar, BottomNav or MoreSheet click asks first, and the browser prompts on a reload
// or close. It never touches the topbar back.
export function useShellNavigationGuard({
  isDirty,
  registerNavigationInterceptor,
}: ShellNavigationGuardOptions): ShellNavigationGuard {
  const router = useRouter();
  const confirmation = useDiscardConfirmation(isDirty);
  const { ask, close, href } = confirmation;

  useShellInterception(isDirty, ask, registerNavigationInterceptor);
  useBeforeUnloadPrompt(isDirty);

  return {
    discardConfirmOpen: confirmation.open,
    closeDiscardConfirm: close,
    handleConfirmDiscard: () => {
      close();
      if (href !== null) router.push(href);
    },
  };
}

// Unsaved-changes guard for a create or edit page: the Cancelar click, the topbar back, a shell
// navigation click and the browser's own reload or close prompt.
export function useUnsavedChangesGuard({
  isDirty,
  leaveHref,
  setOnBackOverride,
  registerNavigationInterceptor,
}: UnsavedChangesGuardOptions): UnsavedChangesGuard {
  const router = useRouter();
  const confirmation = useDiscardConfirmation(isDirty);
  const { ask, close, href } = confirmation;
  const requestLeave = useCallback(() => {
    if (isDirty) {
      ask(null);
      return;
    }
    router.push(leaveHref);
  }, [ask, isDirty, leaveHref, router]);

  useShellInterception(isDirty, ask, registerNavigationInterceptor);
  useBeforeUnloadPrompt(isDirty);
  useTopbarBackGuard(requestLeave, setOnBackOverride);

  return {
    discardConfirmOpen: confirmation.open,
    closeDiscardConfirm: close,
    handleCancelClick: (event) => {
      if (!isDirty) return;
      event.preventDefault();
      ask(null);
    },
    requestLeave,
    handleConfirmDiscard: () => {
      close();
      router.push(href ?? leaveHref);
    },
  };
}
