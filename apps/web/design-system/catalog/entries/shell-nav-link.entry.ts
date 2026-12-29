import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Shell nav link',
  intent:
    'The link every shell draws its navigation items with: a normal link that first asks the page whether it holds unsaved edits, or a disabled item.',
  usage: [
    'Use it for a shell navigation item (the sidebar, the bottom bar, the "Mais" sheet, the customer tabs and menus), never `next/link` directly: it is what makes a navigation ask before it discards a dirty form.',
    'A disabled item (a suspended account keeps only the subscription page) is a `<span aria-disabled="true">` with no `href` and no handler; only its `data-*` attributes survive.',
    'A click on the page\u2019s own path, a modified click (a new tab) and an external URL are never asked.',
    'The look is the caller\u2019s `className`; the link carries none of its own.',
  ],
  variants: ['link', 'disabled'],
  states: ['link', 'disabled (`aria-disabled`)', 'navigation guarded by unsaved edits'],
  a11y: standardA11y({
    keyboard: 'a link is one Tab stop; a disabled item is not a stop',
  }),
  codePaths: ['apps/web/shared/components/ShellNavLink.tsx'],
  owner: 'repository author',
  shell: { context: 'shared', partials: ['dashboard', 'customer'] },
  deviations: [
    'It sits in `shared/components/`, not `ui/`: it knows the navigation guard, so it is not a primitive (docs/ENGINEERING_RULES_FRONTEND.md § UI layer model). `catalog-coverage` does not scan it; change the entry in the same commit as the component.',
  ],
};
