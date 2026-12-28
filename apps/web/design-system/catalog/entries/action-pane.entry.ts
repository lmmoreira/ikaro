import type { CatalogEntry } from '../catalog-entry';

export const entry: CatalogEntry = {
  name: 'ActionPane',
  intent:
    "Holds a form or detail screen's buttons and its feedback: a sticky card on desktop, a fixed bar on mobile.",
  usage: [
    'Every create, edit and confirm screen puts its buttons here, not at the foot of the form.',
    'Desktop (lg and up) draws a sticky aside; below lg a bar is fixed to the bottom of the screen.',
    "Give the screen's outcome as `feedback`: it shows under the buttons on desktop and above them on the bar.",
    "`mobileActions` replaces the bar's buttons when the mobile screen needs a different set.",
    "`MobileActionBar` alone is for a screen whose controls are not an action pane's.",
    'The bar carries `data-mobile-action-bar`; while one is on the page, `globals.css` adds bottom scroll padding below lg, so a field focused from the keyboard is never scrolled under it.',
  ],
  variants: [
    'feedback: none',
    'feedback: error',
    'feedback: success',
    'desktopTop block',
    'mobileActions',
  ],
  states: ['desktop (aside)', 'mobile (bar)', 'with feedback'],
  a11y: [
    { check: 'axe with colour contrast, at 390 and 1280', result: 'no violation in any story' },
    { check: 'keyboard and focus order', result: 'Tab visits the controls in reading order' },
    {
      check: 'focus indicator, also in forced colors',
      result: 'every focused control draws an outline (forced colors) or a ring',
    },
    { check: 'target size (2.5.8)', result: 'every enabled control is at least 24 by 24 CSS px' },
    { check: 'reduced motion', result: 'only colour changes of 150 ms run' },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'no sideways scroll and no clipped content',
    },
    {
      check: 'breakpoints',
      result: 'the desktop aside shows at 1280 and the mobile bar at 390, never both',
    },
  ],
  codePaths: ['apps/web/shared/components/ui/action-pane.tsx'],
  htmlEquivalent: 'action-pane',
  owner: 'repository author',
  deviations: [
    "The mobile bar's border-gray-200 bg-white became border-border bg-background: the same white, the border a slightly different gray (slate).",
  ],
};
