import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Calendar',
  intent: 'A month grid to pick a day or a range of days.',
  usage: [
    'Use it inside a popover next to a date field; the field, not the grid, carries the label.',
    '`mode="single"` picks a day, `mode="range"` a period; `disabled` takes matchers (`before`, `dayOfWeek`).',
    'Arrows move the focused day, PageUp and PageDown change month, Enter selects.',
    'Give a story or a test a fixed `defaultMonth` and `today`: the grid otherwise follows the clock.',
  ],
  variants: ['single', 'range', 'disabled days'],
  states: [
    'today',
    'selected',
    'range middle',
    'outside day',
    'disabled day',
    'focus (the browser focus ring)',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/calendar.tsx'],
  htmlEquivalent: 'calendar',
  owner: 'repository author',
  deviations: [],
};
