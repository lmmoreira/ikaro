import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'HeroModule',
  intent:
    'The opening section of a tenant’s hotsite: a title, an optional subtitle and eyebrow, a primary call to action and an optional secondary one.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`, so what is shown here is what is published.',
    'Pick the variant by the tone of the page: `centered` for a short promise, `left-aligned` for a promise beside the booking card, `immersive` when a photo carries the section.',
    'Every call to action names a section of the same page (`booking-form`, `service-list`, `gallery`, `testimonials`, `about`, `contact`); an empty primary label renders no button and keeps the heading.',
    'The section never reads a dashboard token: colours, radius, fonts and the button look all come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title, subtitle, eyebrow and call-to-action copy, the variant, the background photo and its focal point, the content anchor, and (through the branding) colours, radius, button style, heading weight and case, section spacing.',
  ],
  variants: [
    'variant: centered',
    'variant: left-aligned',
    'variant: immersive',
    'secondary call to action',
    'eyebrow and subtitle',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'without a secondary action',
    'hover and focus on a call to action',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/HeroModule.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
    'apps/web/shells/hotsite/components/BrandCard.tsx',
  ],
  htmlEquivalent: 'hero-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
  ],
};
