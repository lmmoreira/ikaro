import type { CatalogA11yResult } from './catalog-entry';

// The docs/DESIGN_SYSTEM.md § 11. Accessibility checklist, item by item, with the result every form-control entry
// reports unless it says something more specific. An entry overrides an item by key.
export type A11yKey = 'axe' | 'keyboard' | 'focus' | 'target' | 'motion' | 'reflow' | 'pointer';

const DEFAULTS: Record<A11yKey, CatalogA11yResult> = {
  axe: {
    check: 'axe with colour contrast, at 390 and 1280',
    result: 'no violation in any story',
  },
  keyboard: {
    check: 'keyboard and focus order',
    result: 'Tab visits the controls in reading order',
  },
  focus: {
    check: 'focus indicator, also in forced colors',
    result:
      'a visible ring on the control and a transparent outline (focus:outline-hidden) that forced colors paints, never outline-none alone',
  },
  target: {
    check: 'target size (2.5.8)',
    result: 'every enabled control is at least 24 by 24 CSS px',
  },
  motion: {
    check: 'reduced motion',
    result: 'only colour changes of at most 200 ms run',
  },
  reflow: {
    check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
    result: 'no sideways scroll and no clipped content',
  },
  pointer: {
    check: 'pointer modes',
    result: 'no hover-only colour: nothing is left behind after a tap on a touch screen',
  },
};

export function standardA11y(
  overrides: Partial<Record<A11yKey, string>> = {},
): readonly CatalogA11yResult[] {
  return (Object.keys(DEFAULTS) as A11yKey[]).map((key) => ({
    check: DEFAULTS[key].check,
    result: overrides[key] ?? DEFAULTS[key].result,
  }));
}
