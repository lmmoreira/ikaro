import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'TestimonialsModule',
  intent:
    'The customer-quotes section of a tenant’s hotsite: a titled set of testimonials in a grid, a carousel or as large editorial pull-quotes.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'Pick the layout by the number and length of quotes: `grid` for three or more short ones, `carousel` to show one at a time, `editorial-quote` for a few long ones where typography carries the section.',
    'A testimonial has an author and a text; the star rating and the avatar are optional. The carousel steps with previous and next buttons and shows no buttons for a single quote.',
    'A module with no testimonials renders nothing.',
    'The section never reads a dashboard token: colours, radius, shadow, fonts and the button look come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title and eyebrow, the layout, each quote with its author, rating and avatar, and (through the branding) colours, radius, shadow, button style, heading weight and case, section spacing.',
  ],
  variants: [
    'layout: grid',
    'layout: carousel',
    'layout: editorial-quote',
    'star rating',
    'avatar',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'carousel with one quote (no buttons)',
    'hover and focus on a carousel button',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/TestimonialsModule.tsx',
    'apps/web/shells/hotsite/components/TestimonialCard.tsx',
    'apps/web/shells/hotsite/components/TestimonialsCarousel.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'testimonials-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The carousel shows its first quote; stepping to the others is an interaction, not a story.',
  ],
};
