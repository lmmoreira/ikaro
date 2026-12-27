import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'BrandCard',
  intent:
    'The tenant’s name and tagline set on a card: the right panel of a left-aligned hero or booking call-to-action section.',
  usage: [
    'It is the panel a module shows when its `rightPanel` is `brand-card`; it is never placed on its own. A section that wants a photo or a booking card beside the text uses that panel instead.',
    'The card is drawn on the tenant’s secondary colour with its derived text colour, so the name stays readable whatever palette the tenant picks; it never reads a dashboard token.',
    'The tagline is optional: without one the card shows the name alone.',
    'What a tenant may customise: the business name and tagline (their copy), and through the branding the secondary and primary colours (the card’s fill and its border), radius and the muted text tint.',
  ],
  variants: ['name and tagline', 'name only'],
  states: ['default branding', 'custom branding (gallery only)'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shells/hotsite/components/BrandCard.tsx'],
  htmlEquivalent: 'brand-card',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
  ],
};
