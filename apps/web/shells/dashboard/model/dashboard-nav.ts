import {
  Boxes,
  Calendar,
  Clock,
  CreditCard,
  FileText,
  Globe,
  Landmark,
  Tags,
  Settings,
  Star,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { FeatureKey } from '@ikaro/types';
import { isRouteLocked } from '@/shared/lib/billing/feature-registry';

// The one list of the staff dashboard's navigation. The sidebar, the mobile bottom bar and the
// "Mais" sheet are three views of it (each entry says which it appears in), so an item is written
// once and the rule "shown, hidden or locked" is decided once, by `resolveDashboardNav`. A new
// section is one entry here (plus its `ROUTE_FEATURES` row when a feature owns it, the route and the
// label key); no component names an item or a feature.
//
// Not in the list, on purpose: the two `SchedulingExceptions*NavItem` components. They carry their
// own pending-count badge, so the shells still compose them (below "Agenda" in the sidebar, first in
// the sheet's manager section).

export type DashboardNavRole = 'STAFF' | 'MANAGER';

// An optional module the manager switches on, which hides its item while it is off (an item the
// tenant is not entitled to is shown locked instead, whatever the switch says).
type DashboardNavToggle = 'leadForm';
type DashboardNavToggles = Readonly<Record<DashboardNavToggle, boolean>>;

type DashboardNavLabelKey =
  | 'nav.bookings'
  | 'nav.schedule'
  | 'nav.services'
  | 'nav.loyalty'
  | 'nav.leads'
  | 'nav.resources'
  | 'nav.team'
  | 'nav.settings'
  | 'nav.hotsite'
  | 'nav.billing'
  | 'nav.platformAccounts'
  | 'nav.platformPrices';

interface DashboardNavEntry {
  readonly href: string;
  readonly labelKey: DashboardNavLabelKey;
  readonly Icon: LucideIcon;
  // `main` items sit above the "Somente Gerente" label, `manager` items below it, and `platform`
  // items below "Somente Ikaro" (the platform owner's own section, M26-S42).
  readonly group: 'main' | 'manager' | 'platform';
  readonly roles: readonly DashboardNavRole[];
  readonly surfaces: {
    readonly sidebar: boolean;
    readonly bottomTab: boolean;
    readonly sheet: boolean;
  };
  readonly toggle?: DashboardNavToggle;
  // Shown only to the manager of the platform owner's own tenant (`isPlatformOwner`, answered by the
  // backend). The web never compares a slug.
  readonly ownerOnly?: boolean;
  // The item stays a link while the tenant is suspended (the subscription page: the one page a
  // suspended manager works in). Every item without it is drawn disabled then.
  readonly reachableWhenSuspended?: boolean;
  // Read by the sidebar only (the E2E specs click these).
  readonly testId?: string;
}

const BOTH_ROLES: readonly DashboardNavRole[] = ['STAFF', 'MANAGER'];
const MANAGER_ONLY: readonly DashboardNavRole[] = ['MANAGER'];

export const DASHBOARD_NAV: readonly DashboardNavEntry[] = [
  {
    href: '/dashboard/bookings',
    labelKey: 'nav.bookings',
    Icon: Calendar,
    group: 'main',
    roles: BOTH_ROLES,
    surfaces: { sidebar: true, bottomTab: true, sheet: false },
  },
  {
    href: '/dashboard/schedule',
    labelKey: 'nav.schedule',
    Icon: Clock,
    group: 'main',
    roles: BOTH_ROLES,
    surfaces: { sidebar: true, bottomTab: true, sheet: false },
  },
  {
    href: '/dashboard/services',
    labelKey: 'nav.services',
    Icon: Wrench,
    group: 'main',
    roles: BOTH_ROLES,
    surfaces: { sidebar: true, bottomTab: true, sheet: false },
  },
  {
    href: '/dashboard/loyalty',
    labelKey: 'nav.loyalty',
    Icon: Star,
    group: 'main',
    roles: BOTH_ROLES,
    surfaces: { sidebar: true, bottomTab: true, sheet: false },
  },
  {
    href: '/dashboard/leads',
    labelKey: 'nav.leads',
    Icon: FileText,
    group: 'main',
    roles: BOTH_ROLES,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
    toggle: 'leadForm',
    testId: 'sidebar-nav-leads',
  },
  {
    href: '/dashboard/resources',
    labelKey: 'nav.resources',
    Icon: Boxes,
    group: 'manager',
    roles: MANAGER_ONLY,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
    testId: 'sidebar-nav-resources',
  },
  {
    href: '/dashboard/team',
    labelKey: 'nav.team',
    Icon: Users,
    group: 'manager',
    roles: MANAGER_ONLY,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
  },
  {
    href: '/dashboard/settings',
    labelKey: 'nav.settings',
    Icon: Settings,
    group: 'manager',
    roles: MANAGER_ONLY,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
  },
  {
    href: '/dashboard/hotsite',
    labelKey: 'nav.hotsite',
    Icon: Globe,
    group: 'manager',
    roles: MANAGER_ONLY,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
  },
  // The subscription page. Manager only, and deliberately ungated in `UNGATED_ROUTES`: it is the one
  // page a suspended manager still reaches.
  {
    href: '/dashboard/billing',
    labelKey: 'nav.billing',
    Icon: CreditCard,
    group: 'manager',
    roles: MANAGER_ONLY,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
    reachableWhenSuspended: true,
    testId: 'sidebar-nav-billing',
  },
  // "Somente Ikaro": the platform owner's operator cases (M26-S42). Not feature-gated (no
  // `ROUTE_FEATURES` row) and unreachable while the tenant is suspended, like every page but billing.
  {
    href: '/dashboard/platform/accounts',
    labelKey: 'nav.platformAccounts',
    Icon: Landmark,
    group: 'platform',
    roles: MANAGER_ONLY,
    ownerOnly: true,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
    testId: 'sidebar-nav-platform-accounts',
  },
  {
    href: '/dashboard/platform/prices',
    labelKey: 'nav.platformPrices',
    Icon: Tags,
    group: 'platform',
    roles: MANAGER_ONLY,
    ownerOnly: true,
    surfaces: { sidebar: true, bottomTab: false, sheet: true },
    testId: 'sidebar-nav-platform-prices',
  },
];

export interface ResolvedDashboardNavItem extends DashboardNavEntry {
  // The route's feature is one the tenant does not hold (UC-125): the item is drawn with a padlock.
  // Never true for a disabled item: a suspended tenant has not lost its features, it is suspended.
  readonly locked: boolean;
  // The tenant is suspended and the item is not one a suspended manager can still reach (UC-121):
  // drawn as a disabled link, never followed.
  readonly disabled: boolean;
}

export interface DashboardNav {
  readonly sidebarMain: readonly ResolvedDashboardNavItem[];
  readonly sidebarManager: readonly ResolvedDashboardNavItem[];
  // The "Somente Ikaro" items: empty for everyone but the platform owner's manager.
  readonly sidebarPlatform: readonly ResolvedDashboardNavItem[];
  readonly bottomTabs: readonly ResolvedDashboardNavItem[];
  // The sheet's header-less items (either role), then its manager section.
  readonly sheetMain: readonly ResolvedDashboardNavItem[];
  readonly sheetManager: readonly ResolvedDashboardNavItem[];
  readonly sheetPlatform: readonly ResolvedDashboardNavItem[];
  // Whether the "Mais" button and the sheet exist for this caller: a manager always has items in
  // it, staff only when a toggled module's item is shown (or locked).
  readonly hasSheet: boolean;
  // False while the tenant is suspended. The items composed by the shell outside this registry (the
  // scheduling-exceptions entries) read it from here to draw themselves disabled.
  readonly operational: boolean;
}

interface ResolveInput {
  readonly role: DashboardNavRole;
  // The features the tenant does not hold.
  readonly lockedFeatures: readonly FeatureKey[];
  readonly toggles: DashboardNavToggles;
  // Defaults to `true` (a failed access read fails open).
  readonly operational?: boolean;
  // Whether the caller's tenant is the platform owner's. Defaults to `false` (a failed read fails
  // CLOSED: the section is never shown on a doubt).
  readonly isPlatformOwner?: boolean;
}

// What each surface draws for this caller. An item is shown to a role it is meant for. A toggled item
// has three states: shown (entitled and switched on), hidden (entitled, switched off) and locked
// (not entitled, shown with a padlock whatever the switch says). The feature always comes from the
// route registry (`ROUTE_FEATURES`), so nothing here names one.
export function resolveDashboardNav({
  role,
  lockedFeatures,
  toggles,
  operational = true,
  isPlatformOwner = false,
}: ResolveInput): DashboardNav {
  const visible = DASHBOARD_NAV.filter((entry) => entry.roles.includes(role))
    .filter((entry) => entry.ownerOnly !== true || isPlatformOwner)
    .map((entry): ResolvedDashboardNavItem => {
      const disabled = !operational && entry.reachableWhenSuspended !== true;
      // A suspended account still holds what it bought (its access answer lists no feature, so every
      // route reads as locked): a disabled item never wears the padlock of a feature not bought.
      return { ...entry, locked: !disabled && isRouteLocked(entry.href, lockedFeatures), disabled };
    })
    .filter((item) => item.toggle === undefined || toggles[item.toggle] || item.locked);

  const on = (surface: keyof DashboardNavEntry['surfaces'], group?: DashboardNavEntry['group']) =>
    visible.filter(
      (item) => item.surfaces[surface] && (group === undefined || item.group === group),
    );

  const sheetMain = on('sheet', 'main');
  return {
    sidebarMain: on('sidebar', 'main'),
    sidebarManager: on('sidebar', 'manager'),
    sidebarPlatform: on('sidebar', 'platform'),
    bottomTabs: on('bottomTab'),
    sheetMain,
    sheetManager: on('sheet', 'manager'),
    sheetPlatform: on('sheet', 'platform'),
    hasSheet: role === 'MANAGER' || sheetMain.length > 0,
    operational,
  };
}
