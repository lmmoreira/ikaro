import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Confirmation',
  intent:
    'The last question before something that is hard to undo: a confirmation page for an action on a record, or a dialog for leaving a form with unsaved edits.',
  usage: [
    'Use a **confirmation page** for an action that changes a record and has consequences the user should read first (deactivate a resource or a staff member): the warning in a card, the action pane with the action named in the primary button and **Cancelar** to leave.',
    'Use a **dialog** for a question that interrupts the screen the user is on, never for an action with consequences to read: `UnsavedChangesDialog` (the shared `DiscardChangesDialog` with the repeated words filled in) asks before Cancelar or a navigation leaves a dirty form, with the choice to stay or discard.',
    'The primary button of a confirmation names its action ("Confirmar desativação"); a failed request shows its message in the pane, as a form does.',
    'A one-click action with nothing to read (activate a staff member) is not a confirmation: it is a row action and has no page.',
    'Copy follows docs/DESIGN_SYSTEM.md \u00a7 10: the confirming button names its own action ("Confirmar desativação", never "OK"), "Cancelar" leaves, and an error message opens with "N\u00e3o foi poss\u00edvel \u2026".',
  ],
  variants: ['confirmation page', 'dialog (discard changes)'],
  states: ['asking', 'submitting', 'server error', 'dialog open'],
  a11y: standardA11y({
    keyboard:
      'On the dialog, focus moves in on open and returns to the control that opened it on Escape; Tab stays inside',
  }),
  codePaths: [
    'apps/web/features/booking/components/dashboard/resources/ResourceDeactivateConfirm.tsx',
    'apps/web/features/staff/components/team/DeactivateConfirmPage.tsx',
    'apps/web/shared/components/UnsavedChangesDialog.tsx',
    'apps/web/shared/components/DiscardChangesDialog.tsx',
  ],
  owner: 'repository author',
  pattern: {
    builtSibling:
      'apps/web/features/booking/components/dashboard/resources/ResourceDeactivateConfirm.tsx',
    composes: ['ActionPane', 'Card', 'Dialog family', 'FeedbackMessage'],
    prototypeSimulation:
      'journeys/manager/prototypes/form-actions draws the discard dialog as a static sheet over the form; the product opens it from the dirty form\u2019s Cancelar and the shell\u2019s navigation.',
  },
  deviations: [
    'The customer account has its own confirmation pages (`ConfirmPage`, `CancelConfirmPage`) in `features/customer/components/my-account`; they follow the same shape and are not rendered here.',
    'Nothing fails CI when a confirmation screen changes and this entry does not: `catalog-coverage` does not scan feature files. Change the entry in the same commit as the screen.',
  ],
};
