import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Footer',
  intent:
    'The closing band of a tenant’s hotsite: the brand mark and name, an optional tagline, an optional WhatsApp button and the copyright line.',
  usage: [
    'It is the last module of the page a manager arranges in the editor; the public page and the editor preview render the same component.',
    'The brand mark is the tenant’s logo, or the first letter of the name on the primary colour when no logo is uploaded.',
    'The WhatsApp button shows only when the tenant has a WhatsApp number and has not switched it off (`showWhatsapp`).',
    'The copyright line prints the current year and the tenant’s note; without a note it prints the default one. A story pins the clock so the year never changes the catalog.',
    'The band never reads a dashboard token: its fill, text, button and radius all come from the tenant’s `--ba-*` branding (the secondary colour, or the section’s own surface when the module sets one).',
    'What a tenant may customise: the tagline, the copyright note, whether the WhatsApp button shows, the logo, and through the branding the colours, button radius and the section surface.',
  ],
  variants: [
    'tagline and WhatsApp button',
    'without WhatsApp',
    'name only',
    'custom copyright note',
  ],
  states: ['default branding', 'custom branding (gallery only)', 'no logo (initial badge)'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shells/hotsite/components/Footer.tsx'],
  htmlEquivalent: 'footer',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The year in the copyright line is read from the clock, so every story renders under a pinned clock (`PinnedClock`, 15 January 2026) and prints 2026.',
  ],
};
