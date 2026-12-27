import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'ServiceListModule',
  intent:
    'The services section of a tenant’s hotsite: the active services as cards, a list, a numbered list or feature cards, each with duration, optional price and loyalty points, and an optional action.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'Pick the layout by how many services there are: `grid` or `list` for a few, `numbered` for a sequence, `feature-cards` for a short highlighted set (two or three columns).',
    '`itemAction` decides what a card does: `booking` links into the service-first booking flow, `details` opens the service page (a service without a published page keeps the booking link), `none` leaves the card without an action.',
    'A list with no services shows a short empty message; an empty title hides the heading.',
    'The section never reads a dashboard token: colours, radius, shadow and fonts come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title, eyebrow, whether prices and points show, the layout, the card action and its label, and (through the branding) colours, radius, shadow, fonts, section spacing.',
  ],
  variants: [
    'layout: grid',
    'layout: list',
    'layout: numbered',
    'layout: feature-cards, two columns',
    'layout: feature-cards, three columns',
    'cardTone: ruled',
    'itemAction: booking',
    'itemAction: details',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'prices and points hidden',
    'empty (no services)',
    'service without a description',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/ServiceListModule.tsx',
    'apps/web/shells/hotsite/components/ServiceListCards.tsx',
    'apps/web/shells/hotsite/components/FeatureServiceCard.tsx',
    'apps/web/shells/hotsite/components/ServiceActionLink.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'service-list-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The `tinted` card tone is not shown: its colours are computed per section from the tenant’s branding at render time (hex values), which the generated HTML rule does not allow.',
  ],
};
