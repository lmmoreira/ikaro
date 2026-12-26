import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'PillSelect',
  intent: 'Picks one option among a few short labels, drawn as pills.',
  usage: [
    'Use it for two to six short options (a layout, a mode); more, or longer labels, are a `Select`.',
    'It is a radio group: one tab stop, arrow keys move, a disabled option is skipped.',
    'A selected option that is also disabled still reads as the current pick.',
    'Pass `invalid` with `describedBy` pointing to a `FieldFeedback` for the error.',
  ],
  variants: ['invalid'],
  states: [
    'unselected',
    'selected',
    'disabled',
    'selected and disabled',
    'invalid',
    'hover (pointer only)',
    'focus (the browser focus ring)',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/pill-select.tsx'],
  htmlEquivalent: 'pill-select',
  owner: 'repository author',
  deviations: [
    'The group is one tab stop (the choice, or the first enabled option) and the arrow keys move the choice, skipping a disabled option and wrapping, as a native radio group does. It was one tab stop per option and no arrow keys; the browser check proved it before the fix (21 importers).',
  ],
};
