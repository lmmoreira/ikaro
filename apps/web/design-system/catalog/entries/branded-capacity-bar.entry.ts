import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedCapacityBar',
  intent: 'How full a session is, as a sentence with a bar under it, on a tenant-branded page.',
  usage: [
    'Use it where a visitor compares how many places are left.',
    'The `label` carries the meaning; the bar is decoration and hidden from assistive technology.',
    'What a tenant may customise: the background, the derived accent and the body font.',
  ],
  variants: ['reserved and capacity: the fill, clamped to 0 and 100%'],
  states: ['empty', 'partly full', 'full'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-capacity-bar.tsx'],
  htmlEquivalent: 'branded-capacity-bar',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
    'Existing hotsite screens still style their own control; they move to this component when a story changes them (TD78-S15b).',
  ],
};
