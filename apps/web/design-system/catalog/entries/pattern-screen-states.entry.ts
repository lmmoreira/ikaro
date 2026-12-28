import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Screen states',
  intent:
    'The named states a dashboard screen must cover, each shown by a real screen so the journey manifest can reference a state by name.',
  usage: [
    'A screen answers each question, and every "yes" is a state with a story here: does it fetch on mount (**loading**, **fetch error**), can the data be empty (**empty**), is it a form with validation (**validation error**), does it submit (**submitting**, **server error**, **success**), can it end half done (**partial success**).',
    'Loading is `ListCardSkeleton` inside the card; empty is `ListCardEmpty` (a filter that matches nothing is the same look under the filters); a failed load is `FeedbackMessage` with "Tentar novamente"; a form\u2019s error or success is the action pane\u2019s `feedback`; a field message sits under its field.',
    'A partial success says how much worked and what is left: `RecurringApprovalBanner` ("N de M datas criadas") is the built example; an all-or-nothing action has no partial state.',
    'A state with no built screen today is recorded as a known limitation with a warning tag in the journey, never drawn as a look-alike here.',
    'Each story below is the same story as in its pattern: the state names are what a journey references, the screens are not duplicated.',
    'Copy follows docs/DESIGN_SYSTEM.md \u00a7 10: an empty state opens with "Nenhum" or "Nenhuma", a failed load opens with "N\u00e3o foi poss\u00edvel \u2026" and its retry button is "Tentar novamente".',
  ],
  variants: ['list', 'form', 'confirmation', 'outcome banner'],
  states: [
    'loading',
    'empty',
    'filtered empty',
    'fetch error',
    'validation error',
    'submitting',
    'server error',
    'saved (success)',
    'partial success',
  ],
  a11y: standardA11y({
    keyboard:
      'A state announces itself: an error has `role="alert"`, a success `role="status"`, a loading card is `aria-busy`',
  }),
  codePaths: [
    'apps/web/shared/components/ui/list-card.tsx',
    'apps/web/shared/components/ui/feedback-message.tsx',
    'apps/web/features/booking/components/dashboard/bookings/recurring/RecurringApprovalBanner.tsx',
  ],
  owner: 'repository author',
  pattern: {
    builtSibling: 'apps/web/features/booking/components/dashboard/resources/ResourceListPage.tsx',
    composes: ['ListCard', 'FeedbackMessage', 'FormActionPane', 'FieldFeedback'],
    prototypeSimulation:
      'A prototype draws each state as its own file (`01b-loading`, `01c-empty`, \u2026) and tags it in `index.html`; the product reaches every state from one screen. The README\u2019s variant naming and tags still apply until the journey manifest (Story 13) replaces them.',
  },
  deviations: [
    'A form\u2019s partial failure is on `Patterns/Form screen` (`SettingsForm`: the settings saved and the rename did not); the other built partial outcome is a recurring approval that created fewer dates than the pattern allowed, shown here.',
    'Nothing fails CI when a screen changes and this entry does not: `catalog-coverage` does not scan feature files. Change the entry in the same commit as the screen.',
  ],
};
