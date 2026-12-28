import themeCss from 'tailwindcss/theme.css?raw';
import type { CatalogEntry } from '../catalog-entry';
import { readTailwindTheme } from '../foundations/tailwind-theme';

export const THEME = readTailwindTheme(themeCss);

// The motion utilities the source uses (`foundations/source-scans.spec.ts` keeps each list equal to
// the scan): a use that is not here fails, and so does a listed one that no file uses.
export const DURATIONS: readonly { readonly name: string; readonly use: string }[] = [
  { name: 'duration-200', use: 'The sheet and its scrim slide and fade in (`MoreSheet.tsx`).' },
];

export const TRANSITIONS: readonly { readonly name: string; readonly use: string }[] = [
  { name: 'transition', use: 'The default property set, 150 ms.' },
  { name: 'transition-all', use: 'Several properties at once.' },
  {
    name: 'transition-none',
    use: 'Under reduced motion (`motion-reduce:transition-none`): the change is instant.',
  },
  { name: 'transition-colors', use: 'Hover and focus colour changes: the common case.' },
  { name: 'transition-opacity', use: 'A fade.' },
  { name: 'transition-shadow', use: 'A lifted card.' },
  { name: 'transition-transform', use: 'A slide or a rotation.' },
  {
    name: 'transition-[transform,opacity]',
    use: 'A slide that also fades: the more sheet of the dashboard.',
  },
];

export const ANIMATIONS: readonly { readonly name: string; readonly use: string }[] = [
  { name: 'animate-pulse', use: 'A loading placeholder (skeleton).' },
  {
    name: 'animate-none',
    use: 'Under reduced motion (`motion-reduce:animate-none`): the placeholder stands still.',
  },
];

export const entry: CatalogEntry = {
  name: 'Motion',
  intent:
    'How long a change takes, how it eases and what runs when a user asks for reduced motion.',
  usage: [
    'A colour change takes the default 150 ms (`transition-colors`); a sheet or a scrim takes `duration-200`.',
    'No easing utility is used: every transition takes the default curve.',
    'The only looping animation is the loading placeholder (`animate-pulse`), a loading indicator.',
    'Only the tenant-facing hotsite and public booking files and the shared `ui/` primitives guard motion with `motion-reduce:` (a hover that fades opacity is `motion-reduce:transition-none`, the loading placeholder `motion-reduce:animate-none`, which `ListCardSkeleton` carries so every dashboard list inherits it); the other dashboard files hold without a guard. The browser spec fails a control that animates anything but a brief colour change under `prefers-reduced-motion: reduce`.',
    'Never carry meaning in motion alone.',
  ],
  variants: ['durations', 'transitions', 'easings', 'animations'],
  states: ['rest', 'reduced motion'],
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
      check: 'reduced motion',
      result:
        'the foundation stories run no animation; the component stories walk this check in the browser spec',
    },
  ],
  codePaths: ['apps/web/app/globals.css', 'apps/web/shells/dashboard/components/MoreSheet.tsx'],
  owner: 'repository author',
};
