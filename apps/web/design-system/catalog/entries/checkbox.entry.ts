import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Checkbox',
  intent: 'The native checkbox mark: a yes or no, or one of several independent options.',
  usage: [
    'Prefer `CheckboxField`, which adds the label row so the whole row is the tap target; a bare `Checkbox` is for a mark whose label is laid out by the caller.',
    'A bare mark always sits in a `<label>` (or has an `aria-label`); the mark itself is 16 px.',
    'One yes/no setting that takes effect at once is `SwitchField`; a choice of exactly one of several is `Radio`.',
    'It is a native `<input type="checkbox">`: the browser keyboard handling, form semantics and `getByRole(\'checkbox\')` keep working.',
  ],
  variants: ['className: caller spacing (never the mark colours)'],
  states: [
    'unchecked',
    'checked',
    'disabled',
    'focus (the browser focus ring)',
    'invalid (aria-invalid on the input; the row shows it)',
  ],
  a11y: standardA11y({
    target:
      'a bare 16 px mark is measured by the label it sits in (the label is what a user taps); use CheckboxField so the row is the target by design',
  }),
  codePaths: ['apps/web/shared/components/ui/checkbox.tsx'],
  htmlEquivalent: 'checkbox',
  owner: 'repository author',
  deviations: [
    'The border and the checked accent moved from gray-300 and blue-600 to --input and --primary (blue-600, 0.6% darker): no visible change at 16 px.',
    'a bare 16 px mark is measured by the label it sits in (the label is what a user taps); use CheckboxField so the row is the target by design.',
  ],
};
