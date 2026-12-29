import type { CatalogEntry } from '../catalog-entry';

export const entry: CatalogEntry = {
  name: 'Dialog family',
  intent: 'Asks the user to decide or to fill something without leaving the screen.',
  usage: [
    '`alert-dialog` is a confirmation: the user must choose, Escape cancels, a backdrop click does not.',
    '`dialog` holds a form or read-only content and may be dismissed by Escape or a backdrop click.',
    '`DiscardChangesDialog` is the one "leave and lose edits?" confirmation; `UnsavedChangesDialog` fills in its shared words from a leave guard; `ShellNavigationGuardDialog` is the top-level pages\' version for the sidebar, bottom nav and "Mais" sheet.',
    'Every dialog has a title and a description; a dialog that has no close button composes `DialogClose` with its own translated label.',
    'A bottom sheet is a `dialog` with `motion="sheet"` (the shells\' "Mais" sheet and the booking action sheets): it slides in from the bottom edge and out again. It is a modal like any other, with focus kept inside, Escape and the scrim closing it and focus returning to its opener; the layout classes that dock it to the edge are the caller\'s.',
    'Every overlay, dialog and sheet fades and moves in 120 to 200 ms through the theme animations (`app/globals.css`), which the theme itself switches off under `prefers-reduced-motion`; a new overlay inherits that and writes no keyframes of its own.',
    'Focus moves into the dialog on open and returns to the control that opened it on close, also when the opener is not a Radix trigger.',
  ],
  variants: [
    'dialog',
    'sheet (`motion="sheet"`)',
    'booking action sheet (`BookingActionSheetShell`, kept rendered and driven by `open`)',
    'alert-dialog',
    'DiscardChangesDialog',
    'UnsavedChangesDialog',
    'ShellNavigationGuardDialog',
  ],
  states: ['closed', 'open', 'opened from a trigger', 'opened from state'],
  a11y: [
    { check: 'axe with colour contrast, at 390 and 1280', result: 'no violation in any story' },
    {
      check: 'keyboard and focus order',
      result: 'Tab visits the controls in reading order in every dialog, on desktop and on mobile',
    },
    {
      check: 'focus indicator, also in forced colors',
      result: 'every focused control draws an outline (forced colors) or a ring',
    },
    { check: 'target size (2.5.8)', result: 'every enabled control is at least 24 by 24 CSS px' },
    {
      check: 'reduced motion',
      result:
        'no animation runs: the open, close and sheet animations are switched off in the theme, and only colour changes of 150 ms run',
    },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'no sideways scroll and no clipped content',
    },
    {
      check: 'focus in and out of a dialog',
      result:
        'focus moves into the dialog, stays inside it, and returns to the control that opened it on Escape and on cancel, also when the dialog is opened from state',
    },
  ],
  codePaths: [
    'apps/web/shared/components/ui/dialog.tsx',
    'apps/web/shared/components/ui/alert-dialog.tsx',
    'apps/web/features/booking/components/dashboard/bookings/sheets/BookingActionSheetShell.tsx',
    'apps/web/shared/components/DiscardChangesDialog.tsx',
    'apps/web/shared/components/UnsavedChangesDialog.tsx',
    'apps/web/shells/dashboard/components/ShellNavigationGuardDialog.tsx',
  ],
  htmlEquivalent: 'dialog-family',
  owner: 'repository author',
  deviations: [
    "Enter and exit animation is new (TD78 Story 12): the dialogs appeared and vanished instantly before. The sheet slides, a centred dialog and an alert dialog fade and scale from 96%, the scrim fades; the guard that these are off under reduced motion is the theme's, checked by `source-scans.spec.ts` and by `shells.pw.ts` in a real browser.",
    'Below sm the dialog footers now stack in DOM order (cancel above the primary action) instead of flex-col-reverse, so Tab order and drawn order agree on a phone; desktop is unchanged (a row, primary on the right). Decided by the repository author on TD78 Story 6 review: this moves the primary action to the bottom of every dialog on a phone.',
    'alert-dialog did not return focus to an opener that is not a trigger (a confirmation opened from state, as the unsaved-changes guard does); it now shares useOpenerFocusReturn with dialog.',
    'Border, surface and text moved from gray-200, white, gray-950, gray-900 and gray-500 to --border, --background, --foreground and --muted-foreground: the same white and grays, the foreground a step bluer (slate).',
  ],
};
