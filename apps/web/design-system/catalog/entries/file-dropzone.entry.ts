import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'FileDropzone',
  intent: 'The dashed "click to add a file" card, around a hidden FileInput.',
  usage: [
    'Pass already-translated `title` and `hint`; every other prop (`id`, `accept`, `multiple`, `onChange`, `data-testid`, `aria-*`) reaches the hidden input.',
    '`preview` is drawn above the title, for example the current image.',
    '`invalid` draws the unified invalid look on the card and sets `aria-invalid` on the input.',
    'Keyboard focus lands on the hidden input and the whole card draws the ring (`focus-within`).',
    'A click on the card opens the picker; there is no `htmlFor`.',
  ],
  variants: ['preview', 'hint', 'invalid', 'className: the card'],
  states: [
    'rest',
    'hover (pointer only)',
    'focus (the card draws the ring)',
    'invalid',
    'disabled (the card dims)',
  ],
  a11y: standardA11y({
    target: 'the hidden input is clipped by design; the card is the target and is far above 24 px',
    focus:
      'the card draws the ring and a transparent outline when the hidden input has keyboard focus',
  }),
  codePaths: [
    'apps/web/shared/components/ui/file-dropzone.tsx',
    'apps/web/shared/components/ui/file-input.tsx',
  ],
  htmlEquivalent: 'file-dropzone',
  owner: 'repository author',
  deviations: [
    'The raw palette moved to tokens: the card to --background (was gray-50) with a --input dashed edge (was gray-300, below the 3:1 a field boundary needs), the hover to --ring and --accent (was blue-300 and blue-50/50), the title to --muted-foreground and the hint to --subtle-foreground (was gray-400, under 4.5:1).',
    'New: the card draws a focus ring when its hidden input has focus (it drew nothing, so keyboard focus was invisible), and dims when the input is disabled.',
  ],
};
