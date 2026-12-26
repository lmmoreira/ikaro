import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'PageHeader',
  intent:
    'The header of a dashboard or account page: an optional eyebrow, the `h1`, a description and an actions slot.',
  usage: [
    "The title is always the page's `h1`; the strings are already translated and the component has no copy of its own.",
    'It draws no card chrome: a screen that shows its title inside a `Card` puts this inside the card. It is not the topbar title.',
    "The actions slot is the caller's element, styled and tested by the caller.",
  ],
  variants: ['eyebrow', 'description', 'actions'],
  states: ['title only', 'eyebrow and description', 'with actions'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/page-header.tsx'],
  htmlEquivalent: 'page-header',
  owner: 'repository author',
  deviations: [
    'Title `--foreground` (was gray-900) and description `--muted-foreground` (was gray-500).',
  ],
};
