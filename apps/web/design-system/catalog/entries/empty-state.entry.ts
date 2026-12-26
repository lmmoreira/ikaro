import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'EmptyState',
  intent:
    'The empty list card of the customer account: an icon, a title, a body and an optional action.',
  usage: [
    'Use it where a customer account list has nothing to show yet; the dashboard lists use `ListCardMessage`.',
    'It takes already-translated strings and an icon that is already sized and hidden from assistive technology.',
    "The action is the caller's element, styled and tested by the caller.",
  ],
  variants: ['action'],
  states: ['with action', 'without action'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/empty-state.tsx'],
  htmlEquivalent: 'empty-state',
  owner: 'repository author',
  deviations: [
    'It is `rounded-2xl` where `Card` is `rounded-lg`: the customer account look, kept on purpose. Its edge is `--muted` and its surface `--card` (the same colours as before); the text is `--foreground` and `--muted-foreground`.',
  ],
};
