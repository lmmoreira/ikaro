import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'LeadFormModule',
  intent:
    'The invitation section of a tenant’s hotsite that sends a visitor to the lead form page: a title, an optional subtitle and eyebrow, and one button.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'It is a teaser only: the button links to the tenant’s own lead-form page, where the questions live; the section never shows a form.',
    'Pick the variant by the tone of the page: `centered` for a short promise, `left-aligned` for a promise beside a photo, `immersive` when a full-bleed photo carries the section.',
    'The band is the tenant’s primary colour (`bgStyle: primary`) or its page background (`bgStyle: background`); text and button take the matching derived tokens so the copy stays readable.',
    'The section never reads a dashboard token: colours, radius, fonts and the button look come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title, subtitle, eyebrow and button label, the variant, the band, the photo and its focal point, and (through the branding) colours, radius, button style, heading weight and case, section spacing.',
  ],
  variants: [
    'variant: centered',
    'variant: left-aligned (with and without a photo)',
    'variant: immersive',
    'bgStyle: primary',
    'bgStyle: background',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'without a subtitle',
    'hover and focus on the button',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/LeadFormModule.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'lead-form-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The photos are inline SVG data URIs, not the tenant’s uploads.',
  ],
};
