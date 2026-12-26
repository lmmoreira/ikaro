import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Pagination',
  intent: 'Moves through the numbered pages of a dashboard list.',
  usage: [
    'Use it under a list that has more than one page; it renders nothing for a single page.',
    'Pass `hrefFor` for a server-rendered list (every control is a link) or `onPageChange` for a client-fetched one (every control is a button); the look is the same.',
    'The window is bounded: first, last, two pages around the current one and an ellipsis for each gap.',
    'The current page is `aria-current="page"`; the previous and next controls at the ends are disabled.',
  ],
  variants: ['hrefFor (links)', 'onPageChange (buttons)'],
  states: [
    'first page',
    'middle with ellipses',
    'last page',
    'current page',
    'hover (pointer only)',
    'focus (the browser focus ring)',
    'disabled',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/pagination.tsx'],
  htmlEquivalent: 'pagination',
  owner: 'repository author',
  deviations: [
    'A disabled end of the link bar (the previous link of page 1, the next of the last page) is an anchor with no `href`: it was a link with `pointer-events-none`, so Enter on it still went to `?page=0`. The bar wraps (`flex-wrap`) instead of scrolling sideways at 320 px; both were found by the browser checks.',
    'The raw palette moved to tokens: the current page to --primary and --primary-foreground, the idle hover to --surface-panel (was slate-50, a hair cooler) and the ellipsis to --subtle-foreground (was gray-400, about 2.5:1 on white).',
  ],
};
