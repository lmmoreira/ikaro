import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'RadioField',
  intent: 'A labelled radio row: the whole row is the tap target.',
  usage: [
    'Use it for every radio with visible text; the row, not the 16 px mark, meets the 24 px target size (WCAG 2.5.8).',
    'Rows of one question share a `name` and sit in a `<fieldset>` with a `<legend>`; arrows move inside the group and Tab leaves it.',
    '`variant`, `hint`, `trailing` and `srOnlyLabel` work as in `CheckboxField`.',
    'Never nest another control or a link inside the row.',
  ],
  variants: ['variant: inline', 'variant: menu', 'hint', 'trailing', 'srOnlyLabel'],
  states: [
    'unselected',
    'selected',
    'disabled (the row dims)',
    'focus',
    'hover (menu variant, pointer only)',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/radio-field.tsx'],
  htmlEquivalent: 'radio-field',
  owner: 'repository author',
  deviations: [
    'New component: it replaces the hand-rolled <label> + Radio rows (service requirement, plan tier, resource picker, reassign sheet). The mark stays 16 px.',
  ],
};
