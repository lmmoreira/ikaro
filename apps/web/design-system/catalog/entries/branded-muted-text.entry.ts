import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedMutedText',
  intent:
    'A secondary line (hint, count, caption) of the tenant-branded pages, in the muted colour derived to stay readable on the secondary colour.',
  usage: [
    'Use it for a hint, a count or a caption on the tenant’s secondary colour; it replaces any `opacity-*` class, which would lower a colour already derived to the minimum contrast.',
    'Choose the element with `as`: a paragraph by default, a `span` inside a phrase, a `div` when it wraps blocks.',
    'It is meant for the secondary surface (inside `BrandedPanel`); on the page background use the primary text.',
    'What a tenant may customise: the secondary colour and text colour; the muted colour is derived to be 4.5:1 or better.',
  ],
  variants: ['as: p (default), span, div', 'className: caller spacing and size'],
  states: ['default'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-muted-text.tsx'],
  htmlEquivalent: 'branded-muted-text',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
  ],
};
