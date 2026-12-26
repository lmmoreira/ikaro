import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'TimePicker',
  intent: 'Picks an hour and a minute (and AM or PM) for a time of day.',
  usage: [
    'Use it for business hours and recurring times; the value is always 24h `HH:MM`, only the display follows `timeFormat`.',
    "Pass the tenant's `timeFormat` from `useFormatting()`, never a literal.",
    "It is three `Select` controls; the open lists are the Select entry's.",
  ],
  variants: ['24h', '12h'],
  states: ['default', 'disabled', 'focus (the browser focus ring)'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/time-picker.tsx'],
  htmlEquivalent: 'time-picker',
  owner: 'repository author',
  deviations: ['The colon between the selects moved from gray-400 to --subtle-foreground.'],
};
