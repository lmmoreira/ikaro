import type { CatalogEntry } from '../catalog-entry';

// One row per z-index class (`z-10`, `z-[70]`) the source sets; one hotsite gallery tile sets an inline `zIndex: 1` outside this table. `foundations/source-scans.spec.ts` fails a value used in code
// and missing here, and a value listed here that no file uses any more.
export const LAYERS: readonly {
  readonly z: string;
  readonly layer: string;
  readonly use: string;
}[] = [
  {
    z: '5',
    layer: 'sticky strip',
    use: 'The customer tab nav and the schedule buffer block, above the page content.',
  },
  {
    z: '10',
    layer: 'raised content',
    use: 'A full-card link layer, the sticky customer topbar, a calendar nav button, a timeline event.',
  },
  { z: '15', layer: 'raised event', use: 'A resource-scoped timeline event above its neighbours.' },
  {
    z: '20',
    layer: 'fixed bars',
    use: 'The action pane, the floating create button, the customer bottom nav, a row action above its link layer.',
  },
  {
    z: '30',
    layer: 'sticky filters',
    use: 'The floating filter dock and the schedule sticky strip.',
  },
  {
    z: '50',
    layer: 'dropdown and chatbot',
    use: 'A topbar or hotsite dropdown, the hotsite navigation, the chatbot panel and bubble, and the shell skip link (drawn above the sticky topbar once focused).',
  },
  { z: '70', layer: 'modal', use: 'A dialog, an alert dialog, a popover and a select list.' },
  {
    z: '100',
    layer: 'blocking prompt',
    use: 'The information-completion prompt, above every modal.',
  },
];

export const entry: CatalogEntry = {
  name: 'Layering',
  intent: 'The z-index of each layer of the screen, from content up to a blocking prompt.',
  usage: [
    'Pick the layer, not a number: sticky and fixed bars sit at 20 to 30, a dropdown at 50, a modal at 70; a sheet is a modal (the "Mais" sheet and the booking action sheets are `ui/dialog`), so it sits at 70.',
    'A new value goes in the table below first; the spec fails a z-index the table does not list.',
    'A dialog, an alert dialog, a popover and a select list all sit at 70.',
    'Only a prompt that must block everything (`InformationCompletionPrompt`) sits above a modal, at 100.',
    'A stacking context hides a z-index: check the ancestor before raising a number.',
  ],
  variants: ['z-index layers'],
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
      check: 'focus order versus layer',
      result: 'a modal traps focus (Radix); the table does not change tab order',
    },
  ],
  codePaths: [
    'apps/web/shared/components/ui/dialog.tsx',
    'apps/web/shared/components/SkipLink.tsx',
  ],
  owner: 'repository author',
};
