import type { ButtonProps } from '@/shared/components/ui/button';
import type { CatalogEntry } from '../catalog-entry';

type Variant = NonNullable<ButtonProps['variant']>;
type Size = NonNullable<ButtonProps['size']>;

// Every key of `buttonVariants`; `catalog.spec.tsx` fails when `button.tsx` gains one this list lacks.
export const BUTTON_VARIANTS: readonly Variant[] = [
  'default',
  'destructive',
  'outline',
  'secondary',
  'surface',
  'destructive-outline',
  'ghost',
  'ghost-muted',
  'link',
  'link-destructive',
  'link-muted',
];

export const BUTTON_SIZES: readonly Size[] = ['default', 'sm', 'lg', 'icon', 'icon-sm', 'inline'];

export const entry: CatalogEntry = {
  name: 'Button',
  intent: 'The one control that starts an action; its variant says how much weight the action has.',
  usage: [
    'One `default` button per form or pane: the action the screen exists for.',
    '`outline`, `secondary` and `surface` sit beside it for the secondary action; `surface` on a tinted rail.',
    '`destructive` confirms a destructive action; `destructive-outline` is the destructive action that is not the primary one (reject beside approve).',
    '`ghost`, `ghost-muted` and the `link-*` variants are quiet actions inside a row, a toolbar or a paragraph; `inline` size removes height and padding for a text action inside a sentence.',
    'An icon-only button (`icon`, `icon-sm`) always carries an `aria-label`.',
    'Navigation is a link: use `asChild` with an anchor, never a button that calls `router.push`.',
  ],
  variants: [
    ...BUTTON_VARIANTS.map((v) => `variant: ${v}`),
    ...BUTTON_SIZES.map((s) => `size: ${s}`),
  ],
  states: ['rest', 'hover (pointer only)', 'focus-visible', 'disabled'],
  a11y: [
    { check: 'axe with colour contrast, at 390 and 1280', result: 'no violation in any story' },
    { check: 'keyboard and focus order', result: 'Tab visits the controls in reading order' },
    {
      check: 'focus indicator, also in forced colors',
      result:
        'every focused control draws an outline (forced colors) or a ring (the focus ring uses focus-visible:outline-hidden: the box-shadow ring is removed in forced colors, the transparent outline is not)',
    },
    {
      check: 'target size (2.5.8)',
      result:
        'every enabled control is at least 24 by 24 CSS px (the inline size is the 2.5.8 inline exception)',
    },
    { check: 'reduced motion', result: 'only colour changes of 150 ms run' },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'no sideways scroll and no clipped content',
    },
    {
      check: 'pointer modes',
      result:
        'hover colours apply with a mouse and leave nothing behind after a tap on a touch screen',
    },
  ],
  codePaths: ['apps/web/shared/components/ui/button.tsx'],
  htmlEquivalent: 'button',
  owner: 'repository author',
  deviations: [
    'destructive-outline now draws --destructive-border and --destructive where it drew red-200 and red-700: a slightly stronger border and a slightly brighter red, both on tokens.',
  ],
};
