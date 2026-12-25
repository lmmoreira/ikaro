import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Label',
  intent: 'The name of a field: a plain <label> with the shared look.',
  usage: [
    "Always give it `htmlFor` with the control's `id`; a label that names nothing is not a label.",
    'It sits above the control (`mb-1.5`), semibold, in the foreground colour; a hint or an error goes below the control, never inside the label.',
    'A group of radios or checkboxes is named by a `<legend>`, not a `Label`.',
    'Visible copy is a locale value; the catalog stories use pt-BR sample text.',
  ],
  variants: ['className: caller colour or spacing for a special case'],
  states: ['rest'],
  a11y: standardA11y({
    target: 'a label is not a control; the control it names is measured on its own entry',
    keyboard: 'a label has no focus of its own; a click on it focuses its control',
  }),
  codePaths: ['apps/web/shared/components/ui/label.tsx'],
  htmlEquivalent: 'label',
  owner: 'repository author',
  deviations: [
    'The text colour moved from gray-900 to --foreground (slate-900): a barely visible shift.',
  ],
};
