import {
  AlertTriangle,
  Bell,
  Calendar,
  CalendarDays,
  CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Filter,
  ImageOff,
  Info,
  Lock,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Repeat,
  Search,
  Star,
  Unlock,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { CatalogEntry } from '../catalog-entry';

// Each icon the table lists, by the name it is imported under: a typed map, not a lookup into the
// whole library. `source-scans.spec.ts` keeps the table equal to the source; the spec below checks
// that every listed name has a sample here.
export const SAMPLES: Record<string, LucideIcon> = {
  AlertTriangle,
  Bell,
  Calendar,
  CalendarDays,
  CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Filter,
  ImageOff,
  Info,
  Lock,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Repeat,
  Search,
  Star,
  Unlock,
  Wrench,
  X,
};

// One row per `lucide-react` icon the source imports; `foundations/source-scans.spec.ts` fails an
// icon the source uses and this table lacks, and an icon listed here that no file imports.
export const ICONS: readonly { readonly name: string; readonly use: string }[] = [
  { name: 'AlertTriangle', use: 'A warning or an error state.' },
  { name: 'Bell', use: 'An availability alert or a notification.' },
  { name: 'Calendar', use: 'A date or a day.' },
  { name: 'CalendarDays', use: 'A date range or the schedule.' },
  { name: 'CalendarIcon', use: 'The date picker trigger.' },
  { name: 'Check', use: 'A confirmed or selected item.' },
  { name: 'ChevronDown', use: 'An expandable or a select control.' },
  { name: 'ChevronLeft', use: 'Previous page, month or step.' },
  { name: 'ChevronRight', use: 'Next page, month or step.' },
  { name: 'ChevronUp', use: 'A collapsible section that is open.' },
  { name: 'Clock', use: 'A time.' },
  { name: 'Filter', use: 'The filter control.' },
  { name: 'ImageOff', use: 'A missing image.' },
  { name: 'Info', use: 'A neutral hint.' },
  { name: 'Lock', use: 'A locked item.' },
  { name: 'LogOut', use: 'Sign out.' },
  { name: 'MessageSquare', use: 'A message or a note.' },
  { name: 'MoreHorizontal', use: 'An overflow menu.' },
  { name: 'Plus', use: 'Create or add.' },
  { name: 'Repeat', use: 'A recurring item.' },
  { name: 'Search', use: 'A search field or an empty search.' },
  { name: 'Star', use: 'A rating or loyalty points.' },
  { name: 'Unlock', use: 'An unlocked item or an empty slot.' },
  { name: 'Wrench', use: 'A service.' },
  { name: 'X', use: 'Close or remove.' },
];

// The sizes the source draws icons at, as CSS px (`h-4 w-4` is 16px).
export const ICON_SIZES: readonly { readonly size: string; readonly use: string }[] = [
  {
    size: '12px',
    use: 'A small meta glyph: the booking card, the customer topbar, the new-reservation menu.',
  },
  {
    size: '14px',
    use: 'Beside small text: the bookings list, the lead filters, the nav lock mark.',
  },
  { size: '16px', use: 'The default: beside body text and inside a button; most icons.' },
  { size: '20px', use: 'The topbars, nav items and the tile of an empty state.' },
  { size: '24px', use: 'The floating create button.' },
  { size: '40px', use: 'The illustration of an empty list in the customer account.' },
];

// Files that draw an inline `<svg>` where no `lucide-react` icon exists (a brand mark, the
// chatbot glyphs, a drag handle). `source-scans.spec.ts` keeps this list equal to the source.
export const INLINE_SVG_FILES: readonly string[] = [
  'app/auth/error/page.tsx',
  'app/dashboard/login/page.tsx',
  'features/billing/components/public/TrialGoogleStep.tsx',
  'features/booking/components/dashboard/bookings/detail/BookingDetailMain.tsx',
  'features/booking/components/dashboard/bookings/detail/BookingOutcomeLayout.tsx',
  'features/booking/components/dashboard/bookings/detail/BookingStatusBannerIcon.tsx',
  'features/booking/components/dashboard/bookings/mark-complete/AfterServicePhotoUpload.tsx',
  'features/booking/components/dashboard/bookings/reschedule/SlotConflictAlert.tsx',
  'features/booking/components/public/InvalidLinkView.tsx',
  'features/booking/components/public/PhotoUpload.tsx',
  'features/booking/components/public/SlotPicker.tsx',
  'features/booking/components/public/SubmitInfoSuccessView.tsx',
  'features/customer/components/TenantOptionRow.tsx',
  'features/loyalty/components/dashboard/CustomerLoyaltyEntriesTab.tsx',
  'features/loyalty/components/dashboard/CustomerLoyaltyRedemptionsTab.tsx',
  'features/loyalty/components/dashboard/LoyaltyHistoryHelpers.tsx',
  'features/platform/components/hotsite/LayoutTab.tsx',
  'shared/components/ui/drag-handle.tsx',
  'shells/hotsite/components/HotsiteAuthBarSignedOut.tsx',
  'shells/hotsite/components/HotsiteNavigation.tsx',
  'shells/hotsite/components/chatbot-icons.tsx',
];

export const entry: CatalogEntry = {
  name: 'Iconography',
  intent: 'The icon library, the sizes icons are drawn at and when an icon stands alone.',
  usage: [
    'Icons come from `lucide-react`; import the named icon, never a whole set.',
    'Draw an icon at 16px (`h-4 w-4`) beside body text; larger sizes are for a standalone glyph or an empty state.',
    'An icon beside a visible label is decorative: `aria-hidden`. An icon that stands alone in a button carries an `aria-label` on the button.',
    'An inline `<svg>` is for what the library lacks (a brand mark, the chatbot glyphs); it follows the same `aria-hidden` and size rules.',
    'The icon takes the text colour (`currentColor`): colour it with a text token, and a graphic meets 3:1 (WCAG 1.4.11).',
  ],
  variants: ['lucide-react icons', 'sizes', 'inline svg'],
  states: ['rest'],
  a11y: [
    {
      check: 'axe with colour contrast, at 390 and 1280',
      result: 'no violation in any foundation story',
    },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'rows wrap to one column; no sideways scroll and no clipped content',
    },
    {
      check: 'an icon-only control has a name',
      result:
        'stated in the usage list; `ui/button.tsx` icon sizes are checked in `Components/Button`',
    },
  ],
  codePaths: [
    'apps/web/shells/hotsite/components/chatbot-icons.tsx',
    'apps/web/shared/components/ui/button.tsx',
  ],
  owner: 'repository author',
};
