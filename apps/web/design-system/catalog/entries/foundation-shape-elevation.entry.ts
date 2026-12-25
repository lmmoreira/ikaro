import themeCss from 'tailwindcss/theme.css?raw';
import type { CatalogEntry } from '../catalog-entry';
import { readTailwindTheme } from '../foundations/tailwind-theme';

export const THEME = readTailwindTheme(themeCss);

export const entry: CatalogEntry = {
  name: 'Shape and elevation',
  intent: 'Radius, shadow, borders and the focus ring: how a surface is shaped and lifted.',
  usage: [
    'Buttons and fields use `rounded-md`, a card `rounded-lg`, a dialog `rounded-2xl`, a badge or avatar `rounded-full`.',
    'A card edge is `border-border`; a field edge is `border-input` (3:1); a hover edge is `border-border-strong`.',
    '`shadow-sm` is the resting lift of a button, a field and a card; `shadow-lg` is for what floats above the page (a popover, the floating create button).',
    'The shared primitives draw `focus-visible:ring-1 focus-visible:ring-ring` with `focus-visible:outline-hidden` (a transparent outline, so forced colors still shows the focus); this is the rule for new controls. Older feature code also uses `focus:ring-2`, a blue ring or `outline-none`: converge them when a screen is touched.',
    'A bare `border` or `divide-y` draws in the text colour: always name the colour.',
  ],
  variants: ['radius', 'shadow', 'borders', 'focus ring'],
  states: ['rest', 'focus-visible'],
  a11y: [
    {
      check: 'axe with colour contrast, at 390 and 1280',
      result: 'no violation in any foundation story',
    },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'rows wrap to one column; no sideways scroll and no clipped content',
    },
    {
      check: 'focus indicator, also in forced colors',
      result:
        'the ring is the `outline-hidden` plus `ring-1` pair of `ui/button.tsx`: `Components/Button` is where the browser spec walks it',
    },
  ],
  codePaths: ['apps/web/app/globals.css', 'apps/web/shared/components/ui/button.tsx'],
  owner: 'repository author',
};
