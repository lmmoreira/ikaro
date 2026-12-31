import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandedFeedbackMessage',
  intent:
    'A boxed error, success or warning message of the tenant-branded pages, on its own white surface with a fixed palette so it reads on any tenant colour.',
  usage: [
    'Use it for a form or page level outcome inside the tenant hotsite and the tenant-branded customer flows; the dashboard and the account use `FeedbackMessage`. A hand-written `role="alert"` or `role="status"` box is a lint error.',
    'The error variant is a `role="alert"` div (announced at once); the success and warning variants are an `<output>` (a polite status). Use `warning` for something the reader must act on or know that is not a failure. Choose by outcome, not by look.',
    'Always pass a `title`; `children` is the detail, `hint` a next step. There is no default copy: the caller supplies translated text.',
    'A retry button needs both `onRetry` and `retryLabel`; the types forbid one without the other.',
    '`focusOnMount` moves keyboard focus to the message when it appears (use it for a submit outcome that replaces the form); the box then takes `tabIndex=-1` and no outline.',
    'What a tenant may customise: only the corner radius and the heading and body fonts. The colours are fixed and never follow the palette.',
  ],
  variants: [
    'variant: error (default), success, warning',
    'title, children (detail), hint',
    'onRetry + retryLabel: an optional retry button',
    'focusOnMount: focuses the box when it appears',
  ],
  states: [
    'error',
    'success',
    'warning',
    'with detail and hint',
    'with retry button',
    'focused on mount',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/hotsite/branded-feedback-message.tsx'],
  htmlEquivalent: 'branded-feedback-message',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `style` values that are `var(--ba-*)` references: the tenant branding is applied by inline tokens by design (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception). It shows the default branding only; the custom brandings are gallery-only because their wrapper carries the tenant’s hex values.',
    'The colours are fixed and palette-independent on purpose (`shared/components/hotsite/branded-feedback-palette.ts`): a tenant colour equal to the message colour would make the box vanish, so the message never reads a `--ba-*` colour; only the corner radius and the fonts follow the tenant. `branded-feedback-contrast.spec.ts` pins the ratios.',
    'Because those colours are fixed hex values painted inline, the generated HTML carries inline `style` colours that are not `var(--ba-*)` references; see the inline-style rule report for this entry.',
  ],
};
