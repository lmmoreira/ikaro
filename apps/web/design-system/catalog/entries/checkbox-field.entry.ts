import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'CheckboxField',
  intent: 'A labelled checkbox row: the whole row is the tap target.',
  usage: [
    'Use it for every checkbox with visible text; it is the row, not the 16 px mark, that meets the 24 px target size (WCAG 2.5.8).',
    '`variant="inline"` (default) is a plain row in a form; `variant="menu"` is a padded row with a hover fill, for a list of options in a menu or sheet.',
    '`hint` is a second quiet line; `trailing` is something at the row end, such as a count. Neither is part of the accessible name.',
    '`srOnlyLabel` draws only the mark, inside a 24 px label target, with the label text read by assistive technology (a checkbox in a card or a table row).',
    'Never nest another control or a link inside the row: a click on the row toggles the checkbox.',
  ],
  variants: ['variant: inline', 'variant: menu', 'hint', 'trailing', 'srOnlyLabel'],
  states: [
    'unchecked',
    'checked',
    'disabled (the row dims)',
    'focus',
    'hover (menu variant, pointer only)',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/checkbox-field.tsx'],
  htmlEquivalent: 'checkbox-field',
  owner: 'repository author',
  deviations: [
    'New component: it replaces the hand-rolled <label> + Checkbox rows (filter menus, policy cards, scheduling worklist). The mark stays 16 px.',
  ],
};
