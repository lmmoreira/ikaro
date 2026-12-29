import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Skip link',
  intent:
    'A "Pular para o conte\u00fado" link that is the first stop of a shell and lands in its `main`, so a keyboard user passes the repeated navigation in one keystroke (WCAG 2.4.1).',
  usage: [
    'It is the first focusable element of the dashboard and customer-account shells, drawn by the shell, never by a page.',
    'It is invisible until it takes focus, then fixed above the sticky topbar (`z-50`) so the chrome never hides it (WCAG 2.4.11).',
    'Its target is `#main-content`: the shell\u2019s `<main>` carries that id and `tabindex="-1"`, so following the link moves focus into the content and the next Tab continues inside it.',
    'The hotsite shell has none (a documented deviation, see the Hotsite shell entry).',
  ],
  variants: ['default'],
  states: ['hidden', 'focused (visible)'],
  a11y: standardA11y({
    keyboard:
      'first Tab shows it, Enter moves focus into `main`, the next Tab continues in the page content',
    target: 'at least 24 by 24 CSS px while visible',
    focus:
      'a 2 px ring with an offset on the primary fill, and a transparent outline that forced colors paints',
  }),
  codePaths: ['apps/web/shared/components/SkipLink.tsx'],
  owner: 'repository author',
  shell: { context: 'shared', partials: ['dashboard', 'customer'] },
  deviations: [
    'Nothing fails CI when it changes and this entry does not: `catalog-coverage` does not scan it (it sits beside `ShellNavLink` in `shared/components/`, not `ui/`). Change the entry in the same commit as the component.',
  ],
};
