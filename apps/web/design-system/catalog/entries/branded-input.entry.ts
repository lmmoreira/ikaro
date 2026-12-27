import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedInput',
  intent:
    'A single-line text field of the tenant-branded pages, drawn on the tenant’s secondary colour with its derived text, placeholder and border.',
  usage: [
    'Use it for every text field inside the tenant hotsite and the tenant-branded customer flows; the dashboard and the account use `Input`, never this one. ESLint sends a raw `<input>` in the branded trees here.',
    'A caller passes `invalid` and layout classes, never a colour: the colours come from the `--ba-*` tokens `applyBranding()` derives, so a tenant’s palette repaints it without a change here.',
    'Always pair it with a `<label htmlFor>` or an `aria-label`; the placeholder is a hint, never the name.',
    'An invalid field sets `aria-invalid` from `invalid` and points `aria-describedby` at its `BrandedFieldFeedback`.',
    'The only inline style a caller may add is a border radius (a prefix and input pair joins its corners); a colour never reaches it.',
    'What a tenant may customise: the secondary colour and text colour (the fill and typed text), the corner radius, the page background and the body font. The border is derived to reach 3:1 against the page and the fill on any palette; the invalid outline is fixed red.',
  ],
  variants: [
    'type: each native input type',
    'className: caller width and spacing',
    'style: border radius only',
  ],
  states: ['rest', 'focus', 'filled', 'placeholder', 'invalid (aria-invalid)', 'disabled'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-input.tsx'],
  htmlEquivalent: 'branded-input',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
    'It never reads a dashboard token: the invalid look is `BRANDED_FIELD_INVALID_CLASS`, not the SaaS `aria-invalid` look (`docs/DESIGN_SYSTEM.md` § 14).',
  ],
};
