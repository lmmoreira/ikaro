import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'FileInput',
  intent: 'The visually hidden native file input behind a visible label or button.',
  usage: [
    'It is `sr-only`: the visible control is the `<label>` around or beside it (`FileDropzone`, or a button-looking label); pass `className` only to show it.',
    'The label carries the focus indicator: `has-[input:focus-visible]` ring on a label that wraps the input, because the input itself is clipped.',
    'Forward `accept`, `multiple`, `id` and `onChange` as on a native input; a visible name is the label text.',
    'Prefer `FileDropzone` for a drop area; use `FileInput` alone only for a compact button-looking trigger.',
  ],
  variants: ['className (shows the input)'],
  states: ['rest', 'focus (on the label)', 'disabled'],
  a11y: standardA11y({
    target: 'the input is clipped by design; its label is the target and is at least 24 px high',
    focus:
      'the label wraps the input and draws the ring and a transparent outline when the input has keyboard focus',
  }),
  codePaths: ['apps/web/shared/components/ui/file-input.tsx'],
  htmlEquivalent: 'file-input',
  owner: 'repository author',
  deviations: [
    'The input is 1 px and clipped by design; the browser checks measure its label for target size and focus.',
  ],
};
