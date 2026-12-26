import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'AvailabilityCarousel (dashboard look)',
  intent:
    'A horizontal strip of days to pick the date of a booking, in the staff and customer-account screens.',
  usage: [
    'This entry is the dashboard look, `AvailabilityCarouselView`; `AvailabilityCarousel` fetches the days and renders it for `variant="dashboard"`. The tenant hotsite look is a different implementation in `AvailabilityCarousel` and is not in this entry.',
    'A month marker opens the strip and every month boundary; an unavailable day is disabled, and when no day is available a message says so.',
    'The chevrons scroll the strip and show from 640 px; below that the strip scrolls by touch.',
    'Reschedule (staff and customer) and the staff new-booking flow use it.',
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
    'apps/web/features/booking/components/public/AvailabilityCarouselView.tsx',
    'apps/web/features/booking/components/public/AvailabilityCarousel.tsx',
  ],
  htmlEquivalent: 'availability-carousel',
  owner: 'repository author',
  deviations: [
    'With no enabled day the strip wraps its days and shows no scroll buttons: a scroll region holding only disabled buttons has nothing a keyboard can focus (axe `scrollable-region-focusable`). The strip is `relative` so its `sr-only` month text is clipped by the scroll and does not widen the page at 320 px. Both were found by the browser checks.',
    'Supersedes `journeys/shared/reschedule-picker.css` (`.avc-*`), which stays untouched until Story 20 because 13 frozen prototypes link it.',
    'The dashboard look moved from inline styles to classes with the same values (blue-200 border, blue-700 text, selected blue-600, `rounded-xl`), so the generated HTML has no inline style; it looks the same.',
  ],
};
