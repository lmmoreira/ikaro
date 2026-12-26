import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'WeekDayRow',
  intent: 'A per-weekday open and close row of an hours editor.',
  usage: [
    "Use it for any seven-day editor (the business hours, a resource's own hours): one row per day, two time pickers and a closed checkbox.",
    'Closing a day disables both pickers; the optional "copy to weekdays" action is a link-style button.',
    "The strings are already translated; `timeFormat` is the tenant's `24h` or `12h`.",
  ],
  variants: ['timeFormat', 'copyToWeekdaysLabel'],
  states: ['open', 'closed', 'with copy action', '12h'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/week-day-row.tsx'],
  htmlEquivalent: 'week-day-row',
  owner: 'repository author',
  deviations: [
    'The closed checkbox is a `CheckboxField` row (a 24 px label target) and the copy action a `Button` link of at least 24 px: both were smaller. The divider is `--muted` (the same gray-100) and the en dash `--subtle-foreground` (was gray-400, under 4.5:1). The row that carries the copy action is 4 px taller (the link was about 20 px, now 24). The closed label is `--foreground`, as every `CheckboxField` label is (it was gray-600).',
  ],
};
