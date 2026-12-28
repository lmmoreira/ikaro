import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'ListCard',
  intent: 'The dashboard list card: one rounded card with an optional header over divided rows.',
  usage: [
    'Every dashboard list (Resources, Services, Team, Accounts, Prices, Loyalty search, Lead submissions) is built from it; the filter chips are the header, inside the card.',
    '`ListCardRows` draws the lines between rows with `divide-border`; use `as="ul"` when each row is an `li`.',
    '`ListCardSkeleton` is what the card shows while the list loads, and `ListCardEmpty` (a title, optionally an icon, a body and an action) is what it shows instead of rows when there is nothing to list: the one loading look and the one empty look of every dashboard list.',
  ],
  variants: ['header', 'as', 'rows', 'icon', 'body', 'action'],
  states: [
    'with header',
    'without header',
    'loading',
    'empty',
    'empty with icon body and action',
    'ul rows',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/list-card.tsx'],
  htmlEquivalent: 'list-card',
  owner: 'repository author',
  deviations: [
    'The empty title is `--foreground` semibold and the body `--muted-foreground` (the Resources, Services, Team and Prices empties were one muted gray-500 line, now a title).',
    'The skeleton uses `--muted` (gray-100, the same value) and one shape for every list: Loyalty search lost its trailing pill and gained the pulse.',
  ],
};
