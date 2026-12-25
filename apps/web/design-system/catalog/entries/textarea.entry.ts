import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Textarea',
  intent: 'A multi-line text field with the same look as Input.',
  usage: [
    'Use it for free text of more than one line (notes, descriptions); a single line is an `Input`.',
    'Pair it with a `Label`; an invalid one sets `aria-invalid` and points `aria-describedby` at its `FieldFeedback`.',
    'It has a minimum height of 80 px; a caller sets a larger `rows` or `min-h-*`, never a fixed height.',
  ],
  variants: ['rows: native', 'className: caller width and height'],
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
  codePaths: ['apps/web/shared/components/ui/textarea.tsx'],
  htmlEquivalent: 'textarea',
  owner: 'repository author',
  deviations: [
    'Textarea had no invalid look at all; it now draws the same border, tint and ring as Input from aria-invalid. Callers that passed their own invalid class drop it.',
    'The focus indicator moved from outline-none plus a ring to focus:outline-hidden plus the same ring, so forced colors paints the outline.',
  ],
};
