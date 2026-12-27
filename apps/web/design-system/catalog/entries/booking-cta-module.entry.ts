import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BookingCtaModule',
  intent:
    'The booking call to action of a tenant’s hotsite: a title, an optional subtitle and eyebrow and one button that opens the booking flow.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'Pick the variant by the tone of the page: `centered` for a short invitation, `left-aligned` for copy beside the tenant’s brand card or a photo, `immersive` when a photo carries the section.',
    '`bgStyle` paints the section with the primary colour or the page background; the text colour follows so the copy stays readable.',
    'The button always links to the tenant’s booking page; the label is the tenant’s own.',
    'The section never reads a dashboard token: colours, radius, fonts and the button look all come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title, subtitle, eyebrow and button label, the variant, the background style, the side panel, the background photo and its focal point, the content anchor, and (through the branding) colours, radius, button style, heading weight and case.',
  ],
  variants: [
    'variant: centered, primary background',
    'variant: centered, page background',
    'variant: left-aligned with brand card',
    'variant: immersive',
    'eyebrow and subtitle',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'title and button only',
    'hover and focus on the button',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/BookingCtaModule.tsx',
    'apps/web/shells/hotsite/components/BrandCard.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'booking-cta-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
  ],
};
