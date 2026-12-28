import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'FormActionPane',
  intent: 'The save and cancel actions of a create or edit form, with the form-level feedback.',
  usage: [
    'Use it at the end of every create or edit form; it wraps `ActionPane`, so the desktop aside and the mobile bar are the same two buttons.',
    "The three form-action labels and the placement of feedback are in `docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane.",
    "Pass the leave guard's handler as `onCancelClick` for a form with unsaved edits; Cancel is otherwise a plain link.",
    'Desktop and mobile each render the controls, so the caller gives each its own static test id.',
    "The mobile bar is fixed over the foot of the screen; a form needs no bottom padding of its own beyond the bar's height, because the page scrolls a focused field clear of it.",
  ],
  variants: ['onCancelClick'],
  states: ['default', 'submitting', 'error feedback', 'focus (the browser focus ring)'],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shared/components/ui/form-action-pane.tsx',
    'apps/web/shared/components/ui/action-pane.tsx',
  ],
  htmlEquivalent: 'form-action-pane',
  owner: 'repository author',
  deviations: [],
};
