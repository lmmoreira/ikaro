import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedButton',
  intent:
    'The button of the tenant-branded pages: a primary action in the tenant’s button style, or an outlined way back.',
  usage: [
    'Use it for actions on the hotsite and the tenant-branded customer flows; the dashboard and account use `ui/button`.',
    '`primary` for the one action that moves the flow forward, `secondary` for going back or the lesser choice.',
    'Pass layout classes in `className`, never a colour.',
    'What a tenant may customise: button style, button colours, button radius and the body font.',
  ],
  variants: ['variant: primary | secondary', 'disabled'],
  states: ['default', 'hover', 'focus-visible', 'disabled'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-button.tsx'],
  htmlEquivalent: 'branded-button',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
    'Existing hotsite screens still style their own control; they move to this component when a story changes them (TD78-S15b).',
  ],
};
