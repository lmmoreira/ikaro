import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'FilterChip',
  intent: 'A rounded toggle chip for a list\'s filter row ("Todos (12)", "Ativos (8)").',
  usage: [
    'One chip of the row is `aria-pressed`, so it reads as a toggle button, not a radio.',
    'A choice inside a form is `PillSelect` / `PillMultiSelect`, which carry a label and group semantics.',
    'The chips sit inside the `ListCard` header, never above the card.',
  ],
  variants: ['selected', 'disabled'],
  states: [
    'unselected',
    'selected',
    'disabled',
    'focus (the browser focus ring)',
    'hover (pointer only)',
  ],
  a11y: standardA11y({
    pointer: 'the hover fill applies with a mouse and leaves nothing behind after a tap',
  }),
  codePaths: ['apps/web/shared/components/ui/filter-chip.tsx'],
  htmlEquivalent: 'filter-chip',
  owner: 'repository author',
  deviations: [
    'The text is `--foreground` and the hover fill `--surface-panel` (were gray-900 and slate-50). The unselected edge is `--border`, about 1.2:1 on white: the chip is identified by its label, not its edge, so WCAG 1.4.11 does not ask for more.',
  ],
};
