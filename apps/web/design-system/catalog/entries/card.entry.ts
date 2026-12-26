import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Card',
  intent: 'The white bordered surface every dashboard and account block sits on.',
  usage: [
    'Use `Card` for a block of content; `CardHeader` and `CardContent` are its optional header and body with the standard padding.',
    'A page of plain cards heads each with `text-sm font-semibold`; a card with a larger heading is `SectionCard`.',
    'A list of rows is `ListCard`, not a stack of `Card`s.',
  ],
  variants: ['Card', 'CardHeader', 'CardContent'],
  states: ['default', 'with header and content'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/card.tsx'],
  htmlEquivalent: 'card',
  owner: 'repository author',
};
