import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedFieldFeedback',
  intent:
    'The message under one invalid field of the tenant-branded pages, on its own white chip so it reads on any tenant background.',
  usage: [
    'Use it directly under a branded field to say what is wrong; `BrandedFeedbackMessage` is for a form or page level outcome. A field message carries no ARIA role: the field points `aria-describedby` at it.',
    'Pass the `id` the field references and the translated message as children; with no children it renders nothing.',
    'What a tenant may customise: only the body font. The text colour and its white chip are fixed and never follow the palette.',
  ],
  variants: ['children: the message; empty renders nothing'],
  states: ['message', 'empty (renders nothing)'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-field-feedback.tsx'],
  htmlEquivalent: 'branded-field-feedback',
  owner: 'repository author',
  deviations: [
    'The colours are fixed and palette-independent on purpose (`shared/components/hotsite/branded-feedback-palette.ts`): the text sits on its own white chip so it reads on any tenant background.',
    'Because those colours are fixed hex values painted inline, the generated HTML carries inline `style` colours that are not `var(--ba-*)` references; see the inline-style rule report for this entry.',
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
  ],
};
