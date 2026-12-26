import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'PillMultiSelect',
  intent: 'Toggles any number of options among a few short labels, drawn as pills.',
  usage: [
    'Use it for a few independent options (weekdays); each pill is a toggle button with `aria-pressed`.',
    "The value keeps the options' own order.",
    'Pass `invalid` with `describedBy` pointing to a `FieldFeedback` for the error.',
  ],
  variants: ['invalid'],
  states: [
    'none selected',
    'some selected',
    'disabled',
    'selected and disabled (a saved choice whose option is no longer available)',
    'invalid',
    'hover (pointer only)',
    'focus (the browser focus ring)',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/pill-multi-select.tsx'],
  htmlEquivalent: 'pill-multi-select',
  owner: 'repository author',
  deviations: [],
};
