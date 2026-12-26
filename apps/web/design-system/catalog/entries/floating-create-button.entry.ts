import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'FloatingCreateButton',
  intent:
    'The mobile create action of a dashboard list screen: a round "+" fixed above the bottom nav.',
  usage: [
    'It overlays the viewport instead of sitting in the page flow; from the `lg` breakpoint up it is hidden and the create action is in the topbar.',
    'It is a link (`href`) with the `label` as its accessible name.',
    'Use it only on a list screen that has a create flow.',
  ],
  variants: ['href', 'label'],
  states: ['mobile (below lg)', 'hidden from lg up', 'focus (the browser focus ring)'],
  a11y: standardA11y({
    reflow: 'a fixed button over the viewport corner: no sideways scroll and no clipped content',
  }),
  codePaths: ['apps/web/shared/components/ui/floating-create-button.tsx'],
  htmlEquivalent: 'floating-create-button',
  owner: 'repository author',
  deviations: [
    'The shadow is `--primary` at 35% (was blue-600, 0.6% brighter). The story is mobile-only: from `lg` up the button is `display: none` by design, and the browser check asserts that instead of the 1280 checks.',
  ],
};
