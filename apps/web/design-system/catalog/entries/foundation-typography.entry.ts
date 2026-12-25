import globalsCss from '../../../app/globals.css?raw';
import themeCss from 'tailwindcss/theme.css?raw';
import type { CatalogEntry } from '../catalog-entry';
import { readTailwindTheme } from '../foundations/tailwind-theme';

export const THEME = readTailwindTheme(themeCss);
/** The sans stack `@theme inline` pins in `globals.css`. */
export const SANS_STACK =
  /--font-sans:\s*([^;]+);/
    .exec(globalsCss.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1]
    ?.replaceAll(/\s+/g, ' ')
    .trim() ?? '';
/** The font-family the body rule declares in `globals.css`. */
export const BODY_FONT_STACK =
  /body\s*\{[^}]*font-family:\s*([^;]+);/.exec(globalsCss)?.[1]?.trim() ?? '';

export const entry: CatalogEntry = {
  name: 'Typography',
  intent: 'The font stack, the type scale, the weights, the line heights and how long text is cut.',
  usage: [
    'Use the Tailwind scale (`text-sm`, `text-lg`). An arbitrary size (`text-[0.8125rem]`, as the sidebar draws) is a deviation, not a step of the scale.',
    'A button is `text-sm font-medium`; a form label is `text-sm font-semibold`; a page title is `text-lg font-bold` (`ui/button.tsx`, `ui/label.tsx`, `ui/page-header.tsx`).',
    'Cut one line with `truncate` on an element that can shrink (`min-w-0`); cut several with `line-clamp-N`. Never cut text a user must read to act: wrap it.',
    'Text must reflow at 320 CSS px: allow `break-words` on user-supplied names and e-mail addresses.',
  ],
  variants: ['font stack', 'type scale', 'weights', 'line heights', 'letter spacing'],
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
      check: 'text resize and spacing (1.4.4, 1.4.12)',
      result: 'sizes are in rem, so the browser text size scales them; line heights are unitless',
    },
  ],
  codePaths: ['apps/web/app/globals.css'],
  owner: 'repository author',
};
