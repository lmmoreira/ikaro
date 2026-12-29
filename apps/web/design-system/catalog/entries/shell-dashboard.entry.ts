import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Dashboard shell',
  intent:
    'The frame of every back-office page for staff and managers: a sidebar on desktop, a topbar, a bottom bar and a "Mais" sheet on a phone, around the page content.',
  usage: [
    'It belongs to the dashboard context (docs/DESIGN_SYSTEM.md § 1): tokens, Tailwind and shadcn, never `--ba-*`. The platform "Somente Ikaro" section is a variant of it (`isPlatformOwner`), not a fourth shell.',
    'The navigation is resolved once (`resolveDashboardNav`) and drawn three times from it: the sidebar from `lg`, the bottom bar below it and the sheet behind "Mais". Which items a role sees, which are locked by billing and which are disabled by a suspended account are decided there, never per view.',
    'On a phone the sidebar is hidden and the topbar carries the brand mark and the user\u2019s avatar; from `lg` the avatar goes (the sidebar footer shows the user) and the page title replaces the brand. A drill-down page (one reached from a row or a button) shows a back arrow and title in the topbar instead.',
    'A drill-down page has no bottom bar: its only way out is the back arrow. Top-level pages keep the bar. Which routes are drill-downs is `BottomNav`\u2019s route list; a new drill-down route is added there and to `DRILL_DOWN_FAMILIES` (`design-system/shells/variants.ts`).',
    'A page writes its back target, title and status badge into the topbar through the status provider a layout mounts above the shell (`DashboardTopbarStatusProvider`); the shell only offers the places.',
    'The create action of a list page on a phone is `FloatingCreateButton` (fixed above the bottom bar, hidden from `lg`); the week navigation (`WeekNav`) is a page component, not part of the shell.',
    'The first focusable element is the skip link (`SkipLink`), and `<main id="main-content" tabindex="-1">` is where it lands.',
    'A prototype does not copy this chrome: it includes the generated partial (`design-system/shells/dashboard/<role>-<route>.html`, `<!-- ds:include dashboard role=manager route=/dashboard/bookings -->`).',
  ],
  variants: [
    'manager',
    'staff',
    'platform owner ("Somente Ikaro")',
    'with the "Mais" sheet open',
    'drill-down page (no bottom bar)',
    'with a floating create button',
    'with the week navigation',
  ],
  states: [
    'active item (sidebar and bottom bar, `aria-current="page"`)',
    'locked feature (padlock)',
    'suspended account (every item disabled but the subscription)',
    'drill-down with back arrow and status badge',
    'sheet open',
    'desktop (1280) and mobile (390)',
  ],
  a11y: standardA11y({
    axe: 'no violation with the page-level rules (one main landmark, a level-one heading, content inside landmarks) enabled, at 390 and 1280',
    keyboard:
      'the skip link is the first stop and lands in `main`; then the sidebar (from `lg`) or the bottom bar in reading order; the open sheet traps focus, Escape closes it and focus returns to "Mais"',
    target: 'every sidebar, bottom-bar and sheet item is at least 24 by 24 CSS px',
    motion:
      'the sheet slides in over 200 ms and out over 160 ms, and does neither under `prefers-reduced-motion` (`ui/dialog`)',
  }),
  codePaths: [
    'apps/web/shells/dashboard/components/DashboardShell.tsx',
    'apps/web/shells/dashboard/components/Sidebar.tsx',
    'apps/web/shells/dashboard/components/Topbar.tsx',
    'apps/web/shells/dashboard/components/BottomNav.tsx',
    'apps/web/shells/dashboard/components/MoreSheet.tsx',
    'apps/web/shells/dashboard/components/WeekNav.tsx',
    'apps/web/shells/dashboard/model/dashboard-nav.ts',
    'apps/web/shared/components/SkipLink.tsx',
  ],
  owner: 'repository author',
  shell: { context: 'dashboard', partials: ['dashboard'] },
  deviations: [
    'At 1280 Tab reads the whole sidebar column (down to its sign-out control) before the page column, so the generic top-to-bottom tab-order check departs by design; `catalog.pw.ts` lists the dashboard stories as a reviewed deviation, and the skip link is what lets a user pass the sidebar.',
    'The "Mais" button is hidden from `lg` (the sidebar has every item), so the sheet is a phone affordance. Its story opens it by script only where the button is shown, so at 1280 the story stays closed and the sheet is checked at 390; the centred card the dialog becomes from `lg` is covered by the dialog-family stories.',
    'The story renders the shell with the providers a layout mounts (the status provider, the tenant) and a stubbed network; the billing banner never has an answer, so it is not drawn.',
    'Nothing fails CI when a shell changes and this entry does not: `catalog-coverage` does not scan `shells/` (Story 20 of TD78 closes that gap). Change the entry in the same commit as the shell.',
  ],
};
