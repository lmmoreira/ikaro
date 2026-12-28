import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Form screen',
  intent:
    'A dashboard create or edit screen: the fields in one card, the action pane beside it (under it on mobile), and the form-level message in the pane.',
  usage: [
    'Use it for every create or edit form that leaves the screen when it succeeds (Resource, Service, Staff invite, Price) and for a settings form that stays on the screen.',
    'The pane names the primary button after its action ("Criar recurso", never "Salvar" alone when the action has a name). The leave button is **Cancelar**: it goes to the list and, when the form is dirty, asks first through `UnsavedChangesDialog`.',
    'A top-level settings form has no leave button: it carries **Descartar altera\u00e7\u00f5es**, which resets the form in place and is disabled while the form equals the saved values. **Voltar** is plain navigation on a screen with nothing to lose.',
    'A form\u2019s error or success message lives in the action pane (`FeedbackMessage` through the pane\u2019s `feedback`), never above the fields; a field message sits under its field (`FieldFeedback`) and has no role.',
    'The first invalid field is marked and focused, and the primary button is disabled and labelled while the request is under way, so a double click cannot submit twice.',
    'A create form that works leaves for the list on success: there is no inline success state to show, and a prototype draws the list it lands on instead.',
    'Copy follows docs/DESIGN_SYSTEM.md \u00a7 10: a primary button names its own action ("Criar recurso", never "OK" or "Enviar"), "Cancelar" is the leave-the-screen button, and an error message opens with "N\u00e3o foi poss\u00edvel \u2026".',
  ],
  variants: ['leave form (Cancelar)', 'settings form (Descartar altera\u00e7\u00f5es)'],
  states: [
    'pristine',
    'dirty',
    'validation error',
    'submitting',
    'server error',
    'saved (settings, in place)',
    'partial failure (settings saved, rename failed)',
    'discard confirmation',
  ],
  a11y: standardA11y({
    keyboard:
      'Tab visits the fields in reading order, then the pane (primary, then Cancelar or Descartar); Enter submits; Cancelar on a dirty form opens the dialog and Escape returns focus to Cancelar',
  }),
  codePaths: [
    'apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx',
    'apps/web/features/platform/components/settings/SettingsFormActions.tsx',
    'apps/web/shared/components/ui/form-action-pane.tsx',
  ],
  owner: 'repository author',
  pattern: {
    builtSibling: 'apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx',
    composes: ['FormActionPane', 'ActionPane', 'FeedbackMessage', 'Card', 'Dialog family'],
    prototypeSimulation:
      'journeys/manager/prototypes/form-actions and journeys/customer/prototypes/form-actions draw each state as a separate screen and the dirty-form dialog as a static sheet; the product reaches them from one form. A prototype also draws the success as the destination list, which the product reaches by navigating.',
  },
  deviations: [
    'The two forms stay different on purpose: ResourceCreateForm leaves the screen (Cancelar), SettingsActionPane stays (Descartar altera\u00e7\u00f5es); the pane is two components, not one with a switch.',
    'ResourceCreateForm\u2019s primary button is enabled while the form is clean (it validates on submit); only the settings pane disables it while clean.',
    'Nothing fails CI when a form screen changes and this entry does not: `catalog-coverage` does not scan feature files. Change the entry in the same commit as the screen.',
  ],
};
