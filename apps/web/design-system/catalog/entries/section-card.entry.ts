import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'SectionCard',
  intent: 'A card with a heading, for one section of a settings or detail page.',
  usage: [
    'Use it when a screen is made of titled sections; the title is an `h2`.',
    '`size="compact"` is the heading of a page of plain `Card`s (`text-sm font-semibold`); the default heading is larger.',
    "The content is the caller's; the card draws only the padding and the gap.",
  ],
  variants: ['size'],
  states: ['default', 'compact'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/section-card.tsx'],
  htmlEquivalent: 'section-card',
  owner: 'repository author',
  deviations: ['The heading is `--foreground` (was gray-900, a shade bluer-gray).'],
};
