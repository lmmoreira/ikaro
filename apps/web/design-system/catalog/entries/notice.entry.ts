import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Notice',
  intent: 'Static page content that tells the reader something about the state of the page.',
  usage: [
    'Use it for a trial that is ending, a payment waiting for confirmation, an account without charges.',
    'It has no ARIA role on purpose: it is not a live region. An error or a save result is a `FeedbackMessage`, which carries its own role.',
    '`info` is blue, `warning` amber, `neutral` a quiet panel; the title is optional and so is the body.',
  ],
  variants: ['variant'],
  states: ['info', 'warning', 'neutral', 'title only', 'body only'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/notice.tsx'],
  htmlEquivalent: 'notice',
  owner: 'repository author',
  deviations: [
    'The blue and amber variants moved to the `--tone-*` tokens: the text is step 800 (was 900) and the warning edge step 200 (was 300). `neutral` text is `--foreground` (was gray-800).',
  ],
};
