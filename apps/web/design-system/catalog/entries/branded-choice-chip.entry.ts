import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedChoiceChip',
  intent: 'One choice of a small set on a tenant-branded page, such as a filter or a way in.',
  usage: [
    'Use it for a short row of choices where the current one stays visible; the row is a `fieldset` or a group with a name.',
    '`selected` drives `aria-pressed`; a caller never sets it by hand.',
    'Use `ui/filter-chip` on the dashboard and account.',
    'What a tenant may customise: the secondary colour, the derived accent and text, and the corner radius.',
  ],
  variants: ['selected: true | false', 'disabled'],
  states: ['default', 'selected', 'focus-visible', 'disabled'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-choice-chip.tsx'],
  htmlEquivalent: 'branded-choice-chip',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
    'Existing hotsite screens still style their own control; they move to this component when a story changes them (TD78-S15b).',
  ],
};
