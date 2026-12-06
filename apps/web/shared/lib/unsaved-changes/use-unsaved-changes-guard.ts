import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// Registers the handler the shell's back button calls, or clears it with null. The handler itself
// is passed, never a factory: a shell whose setter is a React state setter adapts it (see
// `useDashboardLeaveGuard`), so this contract reads the same everywhere.
export type OnBackOverrideSetter = (handler: (() => void) | null) => void;

export interface UnsavedChangesGuardOptions {
  readonly isDirty: boolean;
  readonly leaveHref: string;
  // The shell's topbar-back registration. The core imports no shell, so a shell that has one passes
  // it in (the dashboard adapter does); a shell without one omits it and only the Cancelar click
  // and the browser prompt are guarded.
  readonly setOnBackOverride?: OnBackOverrideSetter;
}

export interface UnsavedChangesGuard {
  readonly discardConfirmOpen: boolean;
  readonly closeDiscardConfirm: () => void;
  // For a Cancelar that is a link: cancels the navigation and asks when dirty, otherwise lets it go.
  readonly handleCancelClick: (
    event: Pick<React.MouseEvent<HTMLAnchorElement>, 'preventDefault'>,
  ) => void;
  // For a Cancelar that is a button (no link to follow): asks when dirty, otherwise navigates.
  readonly requestLeave: () => void;
  readonly handleConfirmDiscard: () => void;
}

function useBeforeUnloadPrompt(isDirty: boolean): void {
  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent): void {
      if (!isDirty) return;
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

// Unsaved-changes guard for a create or edit page: the Cancelar click, the topbar back and the
// browser's own reload or close prompt. The Sidebar, BottomNav and MoreSheet are not covered here.
export function useUnsavedChangesGuard({
  isDirty,
  leaveHref,
  setOnBackOverride,
}: UnsavedChangesGuardOptions): UnsavedChangesGuard {
  const router = useRouter();
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const requestLeave = useCallback(() => {
    if (isDirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    router.push(leaveHref);
  }, [isDirty, leaveHref, router]);

  useBeforeUnloadPrompt(isDirty);
  useTopbarBackGuard(requestLeave, setOnBackOverride);

  return {
    discardConfirmOpen,
    closeDiscardConfirm: () => setDiscardConfirmOpen(false),
    handleCancelClick: (event) => {
      if (!isDirty) return;
      event.preventDefault();
      setDiscardConfirmOpen(true);
    },
    requestLeave,
    handleConfirmDiscard: () => {
      setDiscardConfirmOpen(false);
      router.push(leaveHref);
    },
  };
}
