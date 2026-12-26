import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'DragHandle',
  intent: 'The grip a sortable row is dragged by.',
  usage: [
    'It spreads whatever `@dnd-kit` hands the activator (`attributes`, `listeners`) onto the button, so the caller passes them as props.',
    'The accessible name is the `label` prop, already translated; the default content is the six-dot grip.',
    '`touch-none` keeps a touch drag from scrolling the page instead.',
  ],
  variants: ['label', 'children'],
  states: ['default', 'disabled', 'focus (the browser focus ring)', 'hover (pointer only)'],
  a11y: standardA11y({
    pointer: 'the hover colour applies with a mouse and leaves nothing behind after a tap',
  }),
  codePaths: ['apps/web/shared/components/ui/drag-handle.tsx'],
  htmlEquivalent: 'drag-handle',
  owner: 'repository author',
  deviations: [
    'The button is 24 px square around the 20 px grip (it was the grip alone, 20 px, under the 24 px target of WCAG 2.5.8), and its hover is `--foreground` (was gray-600). Measured on the 390 px hotsite editor: each layout row is 2 px shorter than before, because the inline button used to carry a taller line box.',
  ],
};
