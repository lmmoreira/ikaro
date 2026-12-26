import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'SectionLabel',
  intent: 'The uppercase eyebrow of the dashboard screens.',
  usage: [
    'Pick the element that fits where it sits (`as`): a paragraph, a heading, a legend, a `dt`; the look stays shared.',
    '`tone="info"` is the accent colour; margins and layout stay with the caller through `className`.',
  ],
  variants: ['as', 'tone'],
  states: ['default', 'info', 'p', 'h2', 'h3', 'span', 'legend', 'div', 'dt'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/section-label.tsx'],
  htmlEquivalent: 'section-label',
  owner: 'repository author',
  deviations: [
    'The default text is `--muted-foreground` (was gray-500, 1.5% lighter); `info` is `--accent-foreground` (the same blue-700).',
  ],
};
