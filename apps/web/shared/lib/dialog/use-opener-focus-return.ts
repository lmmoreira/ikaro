import { useRef } from 'react';

type AutoFocusHandler = (event: Event) => void;

interface OpenerFocusReturnOptions {
  readonly onOpenAutoFocus?: AutoFocusHandler;
  readonly onCloseAutoFocus?: AutoFocusHandler;
}

// Radix returns focus on close only to a `Trigger`. A dialog opened from state (a sheet mounted by
// its parent, a button that is not a trigger, a guard that opens on a navigation click) would drop
// focus on <body>, so the element that had focus when the dialog opened is remembered and given
// focus back. A caller that prevents the close auto-focus keeps full control of where focus goes.
// Shared by `ui/dialog` and `ui/alert-dialog`, the repo's two modal primitives.
export function useOpenerFocusReturn({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: OpenerFocusReturnOptions): {
  readonly onOpenAutoFocus: AutoFocusHandler;
  readonly onCloseAutoFocus: AutoFocusHandler;
} {
  const openerRef = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (event) => {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus: (event) => {
      onCloseAutoFocus?.(event);
      // A dialog that closes with an exit animation stays mounted for its length, so a guard dialog
      // opened in the same click may already hold focus when this runs: it keeps it.
      const active = document.activeElement;
      const takenByAnotherDialog =
        active instanceof HTMLElement &&
        active.closest('[role="dialog"], [role="alertdialog"]') !== null;
      if (!event.defaultPrevented && !takenByAnotherDialog) openerRef.current?.focus();
    },
  };
}
