import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedPanel',
  intent:
    'A bordered panel of the tenant-branded pages on the tenant’s secondary colour, with an optional small uppercase label.',
  usage: [
    'Use it to group related content on the tenant’s secondary colour inside the hotsite and the tenant-branded customer flows; ESLint sends a raw secondary-colour background here.',
    'Text inside takes the derived `--ba-secondary-text`; put a secondary line in `BrandedMutedText`, never an `opacity-*` class.',
    'The optional `label` is a short heading painted in the derived accent; a caller never picks its colour.',
    'Pass layout classes (padding, spacing, width) in `className`, never a colour.',
    'What a tenant may customise: the secondary colour (surface and border), the derived text and accent, the corner radius and the body font.',
  ],
  variants: [
    'label: present or absent',
    'className: caller padding and layout',
    'testId: a data-testid hook',
  ],
  states: ['default', 'with label'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-panel.tsx'],
  htmlEquivalent: 'branded-panel',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
  ],
};
