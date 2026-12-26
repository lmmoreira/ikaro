import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Command',
  intent: 'A searchable list of options, used inside a popover as a combobox.',
  usage: [
    'Use it for a long list the user filters by typing (fonts, services); a short fixed list is a `Select`.',
    'ArrowDown and ArrowUp move the highlighted item, typing filters, Enter selects; a disabled item is skipped.',
    'Always give the list an empty message, and put `CommandEmpty` after `CommandList`, never inside it: a `listbox` may hold only options and groups, and axe fails an empty one that holds the message.',
  ],
  variants: ['CommandInput', 'CommandList', 'CommandGroup', 'CommandItem', 'CommandEmpty'],
  states: ['items', 'filtered', 'empty', 'highlighted item', 'disabled item'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/command.tsx'],
  htmlEquivalent: 'command',
  owner: 'repository author',
  deviations: [
    'The input row draws the focus (`focus-within` outline, which forced colours paint): the input itself has no ring, and the browser check found no focus indicator on it.',
    'The raw palette moved to tokens: surface to --popover, text to --foreground, the divider to --border, the placeholder to --subtle-foreground (was gray-400, under 4.5:1) and the highlighted item to --muted.',
    '`outline-none` became `outline-hidden` on the input and the item.',
  ],
};
