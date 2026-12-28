import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Detail screen',
  intent:
    'A dashboard screen for one record: the record\u2019s status in the topbar, a back arrow to where the user came from, the facts in cards and the actions in the pane.',
  usage: [
    'Use it for one record opened from a list or a worklist (a booking, a staff member, a resource).',
    'The status is the topbar badge (`TopbarStatusBadge`, written by a `*TopbarBadge` component such as `BookingTopbarBadge`), not a badge in the page body; the page registers it and removes it when it unmounts.',
    'The back arrow is `topbar-back-button`. A detail opened from a list carries `?returnTo=<a /dashboard/ path>`: build the link with `appendReturnTo(path, returnTo)` and read it with `resolveReturnTo`, so back returns to that list and not to the default queue.',
    'The actions the record allows are in the action pane (decision buttons, cancel, complete); a role that may only read sees the pane without buttons.',
    'A record the user can edit in place (a staff member) is a form screen that happens to open on a record: the pane is the form pattern\u2019s.',
    'Copy follows docs/DESIGN_SYSTEM.md \u00a7 10: address the user as "voc\u00ea", a load failure opens with "N\u00e3o foi poss\u00edvel \u2026" with a "Tentar novamente" button, and dates, money and numbers come from `shared/lib/formatting`.',
  ],
  variants: ['read-and-act (booking)', 'edit in place (staff member)', 'with returnTo'],
  states: ['pending', 'approved', 'opened from a list (returnTo)', 'edit pristine'],
  a11y: standardA11y({
    keyboard:
      'Tab visits the back arrow first, then the cards\u2019 controls and the pane in reading order',
  }),
  codePaths: [
    'apps/web/features/booking/components/dashboard/bookings/detail/BookingDetailPage.tsx',
    'apps/web/features/staff/components/team/StaffDetailPage.tsx',
    'apps/web/features/booking/model/booking-navigation.ts',
  ],
  owner: 'repository author',
  pattern: {
    builtSibling:
      'apps/web/features/booking/components/dashboard/bookings/detail/BookingDetailPage.tsx',
    composes: ['ActionPane', 'Card', 'Badge', 'FeedbackMessage', 'LabeledSection'],
    prototypeSimulation:
      'A prototype opens the detail from a static link and draws the back arrow as an anchor; the product writes the arrow, the title and the badge into the topbar from the page and resolves `returnTo` from the URL.',
  },
  deviations: [
    'The story renders the real topbar and status provider around the screen (`patterns/topbar-frame.tsx`) but not the sidebar and the bottom bar: those are the shell, catalogued by Story 12.',
    'The booking detail reads a server-fetched record as a prop and has no loading state; its fetches (slot suggestions, no-show availability) answer 404 in the catalog and the screen shows its record regardless.',
    'Nothing fails CI when a detail screen changes and this entry does not: `catalog-coverage` does not scan feature files. Change the entry in the same commit as the screen.',
  ],
};
