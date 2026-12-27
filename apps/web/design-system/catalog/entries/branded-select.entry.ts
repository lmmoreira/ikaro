import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedSelect',
  intent:
    'A native select of the tenant-branded pages, drawn on the tenant’s secondary colour with its derived text and border.',
  usage: [
    'Use it for every choice among a short list inside the tenant hotsite and the tenant-branded customer flows; the dashboard and the account use `Select`. ESLint sends a raw `<select>` in the branded trees here.',
    'It is the browser’s own select: the option list is drawn by the browser, so keep options short plain text.',
    'A caller passes `invalid` and layout classes, never a colour.',
    'Always pair it with a `<label htmlFor>` or an `aria-label`; give the first option a placeholder label with an empty value when no choice is preselected.',
    'An invalid field sets `aria-invalid` from `invalid` and points `aria-describedby` at its `BrandedFieldFeedback`.',
    'What a tenant may customise: the secondary colour and text colour (the fill and typed text), the corner radius, the page background and the body font. The border is derived to reach 3:1 against the page and the fill on any palette; the invalid outline is fixed red.',
  ],
  variants: ['className: caller width and spacing', 'style: border radius only'],
  states: ['rest', 'focus', 'selected', 'invalid (aria-invalid)', 'disabled'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-select.tsx'],
  htmlEquivalent: 'branded-select',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
    'It never reads a dashboard token: the invalid look is `BRANDED_FIELD_INVALID_CLASS`, not the SaaS `aria-invalid` look (`docs/DESIGN_SYSTEM.md` § 14).',
  ],
};
