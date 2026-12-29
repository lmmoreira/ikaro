import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Customer account shell',
  intent:
    'The frame of the signed-in customer\u2019s own pages (`my-account`): a topbar with the tenant brand and the account menu, tabs from `lg`, a bottom bar on a phone.',
  usage: [
    'It belongs to the customer-account context (docs/DESIGN_SYSTEM.md § 1): the same fixed SaaS palette as the dashboard, drawn inside the tenant layout\u2019s root. It lives in `apps/web/features/customer/components/`, not under `shells/`, because the `my-account` pages are kept together there (docs/DESIGN_SYSTEM.md § 6); it is catalogued as a shell all the same.',
    'There is no sidebar, so the brand stays in the topbar on every breakpoint (unlike the dashboard, whose brand goes from `lg`); the user\u2019s name is next to the avatar from `lg`.',
    'The tabs (`CustomerTabNav`, from `lg`) and the bottom bar (`CustomerBottomNav`, below it) are the same items from `getCustomerNavItems`, filtered by the features the tenant holds.',
    'A drill-down page (a booking opened from the list) has no bottom bar: the bar is drawn only on the tab routes themselves (`shouldShowCustomerBottomNav`), and the page writes a back arrow into the topbar through `CustomerTopbarStatusProvider`.',
    'The account menu offers the way back to the tenant\u2019s site, the tenant switch when the customer has several, and sign-out.',
    'The first focusable element is the skip link, and `<main id="main-content" tabindex="-1">` is where it lands.',
    'A prototype includes the generated partial (`design-system/shells/customer/<tab>.html`).',
  ],
  variants: ['home', 'bookings', 'loyalty', 'drill-down page (no bottom bar)'],
  states: [
    'active tab (`aria-current="page"`)',
    'tabs on desktop, bottom bar on mobile',
    'drill-down with back arrow',
  ],
  a11y: standardA11y({
    axe: 'no violation with the page-level rules enabled, at 390 and 1280',
    keyboard:
      'the skip link is the first stop and lands in `main`; then the topbar, the tabs (from `lg`) or the bottom bar in reading order',
  }),
  codePaths: [
    'apps/web/features/customer/components/CustomerShell.tsx',
    'apps/web/features/customer/components/CustomerTopbar.tsx',
    'apps/web/features/customer/components/CustomerTabNav.tsx',
    'apps/web/features/customer/components/CustomerBottomNav.tsx',
    'apps/web/features/customer/components/customer-nav-items.ts',
    'apps/web/shared/components/SkipLink.tsx',
  ],
  owner: 'repository author',
  shell: { context: 'customer-account', partials: ['customer'] },
  deviations: [
    'Nothing fails CI when this shell changes and its entry does not: `catalog-coverage` does not scan `features/customer` (Story 20 of TD78 closes the gap for shells). Change the entry in the same commit as the shell.',
    'The customer account has no tenant branding of its own: it sits inside the tenant layout\u2019s root but draws the fixed SaaS palette, so it carries no `--ba-*` reads (docs/DESIGN_SYSTEM.md § 1).',
  ],
};
