import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'AvailabilityCarousel (hotsite look)',
  intent:
    'A horizontal strip of days to pick the date of a booking, on the tenant’s public booking page.',
  usage: [
    'This entry is the tenant hotsite look, `AvailabilityCarouselHotsiteView`; `AvailabilityCarousel` fetches the days and renders it for `variant="hotsite"`. The dashboard look is a separate implementation (`AvailabilityCarouselView`, entry `Availability carousel`).',
    'It is drawn by the tenant’s `--ba-*` tokens: the day pill takes the tenant’s radius and secondary colour, the selected day the tenant’s primary and button text colour. It never reads a dashboard token.',
    'A month marker opens the strip and every month boundary; an unavailable day is disabled, and when no day is available the branded message says so while the strip stays.',
    'The chevrons scroll the strip and show from 640 px; below that the strip scrolls by touch.',
    'What a tenant may customise: primary, secondary and text colours, the button text colour, the corner radius and the body font.',
  ],
  variants: ['days', 'fully booked', 'loading', 'load error'],
  states: [
    'default day',
    'selected day',
    'unavailable day',
    'month marker',
    'focus (the browser focus ring)',
    'hover (pointer only)',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/features/booking/components/public/AvailabilityCarouselHotsiteView.tsx',
    'apps/web/features/booking/components/public/AvailabilityCarousel.tsx',
  ],
  htmlEquivalent: 'availability-carousel-hotsite',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The selected day draws a fixed blue shadow (`BRANDED_FIXED_COLOURS.selectedDayShadow`, `0 1px 2px rgba(37, 99, 235, 0.18)`) on every tenant, not one derived from the tenant’s primary colour. It is kept as it was because changing it moves hotsite pixels for custom-branded tenants. Open question for the owner: derive it from `--ba-primary`.',
  ],
};
