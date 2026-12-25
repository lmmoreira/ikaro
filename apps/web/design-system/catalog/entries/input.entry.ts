import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Input',
  intent: 'A single-line text field: the look every text-like field shares.',
  usage: [
    'Always pair it with a `Label` (`htmlFor`) or an `aria-label`; a placeholder is a hint, never the name.',
    'An invalid field sets `aria-invalid` and points `aria-describedby` at its `FieldFeedback`; it passes no invalid class (the look comes from `aria-invalid`).',
    'A number with a unit is `NumberInput`, not an `Input` with a suffix.',
    'The type is the native one (`email`, `tel`, `password`, `date`); the field look does not change with it.',
  ],
  variants: [
    'type: text (default)',
    'type: each native input type (email, tel, password, date)',
    'className: caller width and spacing',
  ],
  states: [
    'rest',
    'hover',
    'focus (ring + transparent outline)',
    'filled',
    'placeholder',
    'invalid (aria-invalid)',
    'disabled',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/input.tsx'],
  htmlEquivalent: 'input',
  owner: 'repository author',
  deviations: [
    'The focus indicator moved from outline-none plus a ring to focus:outline-hidden plus the same ring, so forced colors paints the outline; nothing changes outside forced colors.',
    'The invalid look is one mechanism on the destructive tokens (border, tint and ring) driven by aria-invalid; it used to be red-600/red-50 classes each caller passed.',
  ],
};
