import themeCss from 'tailwindcss/theme.css?raw';
import type { CatalogEntry } from '../catalog-entry';
import { readTailwindTheme } from '../foundations/tailwind-theme';

export const THEME = readTailwindTheme(themeCss);
/** The multiples of the spacing unit the stories draw; any multiple is valid in code. */
export const SPACING_STEPS: readonly number[] = [1, 2, 3, 4, 6, 8, 12, 16];

export const entry: CatalogEntry = {
  name: 'Spacing and layout',
  intent: 'The spacing unit, the breakpoints and the container widths every screen is laid out on.',
  usage: [
    'Every gap, padding and margin is a multiple of one unit (`p-4` is 4 units); do not write a pixel value.',
    'Design mobile first: a base class is the 390 px layout, `md:` and `lg:` add the wider ones.',
    'A screen reflows at 320 CSS px (400% zoom) and at 640 CSS px (200% zoom) without sideways scroll.',
    'Cap a reading column with a container width (`max-w-3xl`), not a pixel value.',
    'A tap target is at least 24 by 24 CSS px (WCAG 2.5.8); the controls of the catalog are larger.',
  ],
  variants: ['spacing unit', 'breakpoints', 'container widths'],
  states: ['rest'],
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
      check: 'target size (2.5.8)',
      result: 'the foundation stories hold no control; the rule is stated in the usage list',
    },
  ],
  codePaths: ['apps/web/app/globals.css'],
  owner: 'repository author',
};
