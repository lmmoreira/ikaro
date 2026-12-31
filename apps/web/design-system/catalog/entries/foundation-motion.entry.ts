import themeCss from 'tailwindcss/theme.css?raw';
import type { CatalogEntry } from '../catalog-entry';
import { readTailwindTheme } from '../foundations/tailwind-theme';

export const THEME = readTailwindTheme(themeCss);

// The motion utilities the source uses (`foundations/source-scans.spec.ts` keeps each list equal to
// the scan): a use that is not here fails, and so does a listed one that no file uses.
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
];

export const ANIMATIONS: readonly { readonly name: string; readonly use: string }[] = [
  { name: 'animate-overlay-in', use: 'The scrim fades in, 150 ms ease-out.' },
  {
    name: 'animate-overlay-out',
    use: 'The scrim fades out, 120 ms ease-in; held at its end until the dialog unmounts.',
  },
  {
    name: 'animate-dialog-in',
    use: 'A centred dialog fades in and grows from 96%, 150 ms ease-out.',
  },
  {
    name: 'animate-dialog-out',
    use: 'A centred dialog fades out and shrinks to 96%, 120 ms ease-in.',
  },
  {
    name: 'animate-sheet-in',
    use: 'A bottom sheet slides up from the edge and fades in, 200 ms ease-out. It is a centred card from `lg`, with a short rise.',
  },
  { name: 'animate-sheet-out', use: 'A bottom sheet slides down and fades out, 160 ms ease-in.' },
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
    'A colour change takes the default 150 ms (`transition-colors`); a dialog, an alert dialog and a sheet take the theme animations listed under Animations in use (120 to 200 ms). No `duration-*` utility is used.',
    'A dialog or sheet animates through `ui/dialog` and `ui/alert-dialog` only: a new overlay mounts on them and inherits the motion and its `motion-reduce:animate-none`, never its own keyframes.',
    'No easing utility is used: every transition takes the default curve.',
    'The only looping animation is the loading placeholder (`animate-pulse`), a loading indicator.',
    'The theme animations are switched off under `prefers-reduced-motion` in `app/globals.css` itself (a `data-[state=open]:animate-*` class would out-rank a `motion-reduce:` class written in the component), so a new overlay on `ui/dialog` cannot forget it. Only the tenant-facing hotsite and public booking files and the shared `ui/` and `hotsite/` primitives guard motion with `motion-reduce:` (a hover that fades opacity is `motion-reduce:transition-none`, the loading placeholder `motion-reduce:animate-none`, which `ListCardSkeleton` carries so every dashboard list inherits it); the other dashboard files hold without a guard. The browser spec fails a control that animates anything but a brief colour change under `prefers-reduced-motion: reduce`.',
    'Never carry meaning in motion alone.',
  ],
  variants: ['transitions', 'easings', 'animations'],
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
  codePaths: [
    'apps/web/app/globals.css',
    'apps/web/shared/components/ui/dialog.tsx',
    'apps/web/shared/components/ui/alert-dialog.tsx',
  ],
  owner: 'repository author',
};
