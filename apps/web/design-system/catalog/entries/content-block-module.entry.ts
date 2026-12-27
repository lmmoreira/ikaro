import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'ContentBlockModule',
  intent:
    'A free-form section of a tenant’s hotsite in one of six layouts: trust points, process steps, an image collage, technical facts or a statement, each with an optional eyebrow, body and call to action.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'Pick the variant by the message: `trust-grid` for reasons to choose the tenant (a rule or tiles), `process-steps` for how it works (plain or ruled), `collage-callout` for copy beside two to four photos, `technical-callout` for facts (beside the copy or as a kicker), `image-statement` and `immersive-statement` for one strong sentence.',
    'The body is restricted Markdown (paragraphs, emphasis, lists, links), never HTML; the call to action names a section of the same page.',
    '`align` sets the text alignment; each variant has its own default.',
    'The section never reads a dashboard token: colours, radius, fonts and the button look all come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title, eyebrow, body, call to action, alignment, variant and its items, images or facts, and (through the branding) colours, radius, button style, heading weight and case, section spacing.',
  ],
  variants: [
    'variant: trust-grid, rule',
    'variant: trust-grid, tiles',
    'variant: process-steps, plain',
    'variant: process-steps, ruled',
    'variant: collage-callout',
    'variant: technical-callout, facts beside the copy',
    'variant: technical-callout, kicker',
    'variant: image-statement',
    'variant: immersive-statement',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'without a call to action',
    'short content (title only)',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/ContentBlockModule.tsx',
    'apps/web/shells/hotsite/components/ContentBlockSpecialLayouts.tsx',
    'apps/web/shells/hotsite/components/RestrictedMarkdown.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'content-block-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The image behind a statement is the section’s own `presentation.background`, which a story does not set, so the statements are shown without one.',
  ],
};
