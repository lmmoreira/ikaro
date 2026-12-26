import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'ListCard',
  intent: 'The dashboard list card: one rounded card with an optional header over divided rows.',
  usage: [
    'Every dashboard list (Resources, Services, Team, Accounts, Prices) is built from it; the filter chips are the header, inside the card.',
    '`ListCardRows` draws the lines between rows with `divide-border`; use `as="ul"` when each row is an `li`.',
    '`ListCardMessage` is what the card shows instead of rows when there is nothing to list.',
  ],
  variants: ['header', 'as'],
  states: ['with header', 'without header', 'message', 'ul rows'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/list-card.tsx'],
  htmlEquivalent: 'list-card',
  owner: 'repository author',
  deviations: ['The message text is `--muted-foreground` (was gray-500, 1.5% lighter).'],
};
