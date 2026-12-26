import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'FontPicker',
  intent: 'Picks a font face from a searchable list, each shown in its own face.',
  usage: [
    'Use it for the hotsite fonts; the caller passes the options and loads the faces.',
    'It is a combobox: Enter or Space opens, typing filters, Enter selects, Escape closes and focus returns to the trigger.',
  ],
  variants: ['searchPlaceholder', 'emptyLabel'],
  states: ['closed', 'open', 'focus (the browser focus ring)'],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shared/components/ui/font-picker.tsx',
    'apps/web/shared/components/ui/popover.tsx',
    'apps/web/shared/components/ui/command.tsx',
  ],
  htmlEquivalent: 'font-picker',
  owner: 'repository author',
  deviations: [
    'Its generated HTML leaves out each font-family: the trigger value and every option are drawn in their own face through an inline style of the real component, and the generated HTML forbids inline styles.',
    'The raw palette moved to tokens (label --foreground, trigger border --border, surface --background, focus --ring) and `outline-none` became `outline-hidden`.',
    '`defaultOpen` was added so the open state can be shown without a click.',
  ],
};
