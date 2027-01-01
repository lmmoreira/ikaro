import type { HotsiteTenantKey } from './hotsite-frame';
import { DASHBOARD_NAV, type DashboardNavRole } from '@/shells/dashboard/model/dashboard-nav';
import { getCustomerNavItems } from '@/features/customer/components/customer-nav-items';
import { FIXTURE_TENANT_SLUG } from './harness';

// Which shell files exist. A variant is a shell name plus the attributes that change its markup: the
// role, the active route, whether the "Mais" sheet is open. The include directive of a static page
// names exactly these (`<!-- ds:include dashboard role=manager route=/dashboard/bookings -->`).

export type DashboardRoleKey = 'manager' | 'staff' | 'owner';

export interface ShellVariant {
  readonly name: 'dashboard' | 'customer' | 'hotsite';
  readonly attrs: Readonly<Record<string, string>>;
  /** True for a shell that wraps the page content; false for a fragment with none (none today). */
  readonly slot: boolean;
  readonly file: string;
}

// The staff role sees the entries the registry gives it; the manager every entry but the platform
// owner's; the owner the full list. One variant per route the role can open from the navigation.
function routesFor(role: DashboardRoleKey): string[] {
  const navRole: DashboardNavRole = role === 'staff' ? 'STAFF' : 'MANAGER';
  return DASHBOARD_NAV.filter(
    (entry) =>
      entry.roles.includes(navRole) &&
      (role === 'owner' ? entry.ownerOnly === true : entry.ownerOnly !== true),
  ).map((entry) => entry.href);
}

function routeSlug(route: string): string {
  return route.replace(/^\/dashboard\//, '').replace(/\//g, '-');
}

export const SHEET_ROUTE = '/dashboard/bookings';

// A drill-down page is reached from a row or a button and has one way out, the topbar back arrow:
// the bottom bar is not drawn (`BottomNav`'s route matchers). One fixed fixture route per family the
// bar hides on, so a prototype includes the chrome of that kind of page; `ds:include` matches the
// attributes exactly, so these routes are the only drill-down pages a prototype can name. A page
// that supplies its own back target and title (a team member or a loyalty customer, written into the
// topbar by the page) is drawn with that state: `PAGE_TOPBAR_STATE`.
export interface DrillDownFamily {
  readonly family: string;
  readonly role: DashboardRoleKey;
  readonly route: string;
}

// What those pages write into the topbar, with a representative name: the back target, the key of its
// label in the `dashboard` messages and the page title.
export interface PageTopbarState {
  // Left out when the topbar derives the back link and title from the route (the invite form).
  readonly back?: {
    readonly href: string;
    readonly labelKey: 'nav.team' | 'nav.loyalty';
    readonly title: string;
  };
  // The role badge a team member's form puts in the topbar.
  readonly staffRole?: 'STAFF' | 'MANAGER';
}

export const PAGE_TOPBAR_STATE: Readonly<Record<string, PageTopbarState>> = {
  'team-invite': { staffRole: 'STAFF' },
  'team-detail': {
    back: { href: '/dashboard/team', labelKey: 'nav.team', title: 'Marina Souza' },
    staffRole: 'STAFF',
  },
  'loyalty-detail': {
    back: { href: '/dashboard/loyalty', labelKey: 'nav.loyalty', title: 'Ana Souza' },
  },
};

// The create button a section layout passes to the shell for its list route.
export const TOPBAR_ACTIONS: Readonly<
  Record<string, { readonly href: string; readonly labelKey: 'teamPage.invite' }>
> = {
  '/dashboard/team': { href: '/dashboard/team/invite', labelKey: 'teamPage.invite' },
};

// One row per family: its name, the role that opens it and its route.
const DRILL_DOWN_ROWS: ReadonlyArray<readonly [string, DashboardRoleKey, string]> = [
  ['booking-detail', 'manager', '/dashboard/bookings/booking-1'],
  ['booking-detail', 'staff', '/dashboard/bookings/booking-1'],
  ['booking-create', 'manager', '/dashboard/bookings/new'],
  ['recurring-detail', 'manager', '/dashboard/bookings/recurring/schedule-1'],
  ['recurring-create', 'manager', '/dashboard/bookings/recurring/new'],
  ['service-action', 'manager', '/dashboard/services/service-1/edit'],
  ['service-create', 'manager', '/dashboard/services/new'],
  ['loyalty-detail', 'manager', '/dashboard/loyalty/customer-1'],
  ['team-invite', 'manager', '/dashboard/team/invite'],
  ['team-detail', 'manager', '/dashboard/team/staff-1'],
  ['team-deactivate', 'manager', '/dashboard/team/staff-1/deactivate'],
  ['resource-create', 'manager', '/dashboard/resources/new'],
  ['resource-detail', 'manager', '/dashboard/resources/resource-1'],
  [
    'scheduling-exception-reschedule',
    'manager',
    '/dashboard/scheduling-exceptions/exception-1/reschedule',
  ],
  ['billing-cancel', 'manager', '/dashboard/billing/cancel'],
  ['billing-discard', 'manager', '/dashboard/billing/discard'],
  ['platform-account-action', 'owner', '/dashboard/platform/accounts/account-1/suspend'],
];

export const DRILL_DOWN_FAMILIES: readonly DrillDownFamily[] = DRILL_DOWN_ROWS.map(
  ([family, role, route]) => ({ family, role, route }),
);

export function pageTopbarStateOf(variant: Pick<ShellVariant, 'attrs'>): PageTopbarState | null {
  const match = DRILL_DOWN_FAMILIES.find(
    ({ role, route }) => variant.attrs.role === role && variant.attrs.route === route,
  );
  return match === undefined ? null : (PAGE_TOPBAR_STATE[match.family] ?? null);
}

export function isDrillDown(variant: Pick<ShellVariant, 'attrs'>): boolean {
  return DRILL_DOWN_FAMILIES.some(
    ({ role, route }) => variant.attrs.role === role && variant.attrs.route === route,
  );
}

export function dashboardVariants(): ShellVariant[] {
  const variants: ShellVariant[] = [];
  for (const role of ['manager', 'staff', 'owner'] as const) {
    for (const route of routesFor(role)) {
      variants.push({
        name: 'dashboard',
        attrs: { role, route },
        slot: true,
        file: `dashboard/${role}-${routeSlug(route)}.html`,
      });
    }
  }
  // The open "Mais" sheet is its own variant: the shell holds it closed until the button is pressed.
  for (const role of ['manager', 'staff'] as const) {
    variants.push({
      name: 'dashboard',
      attrs: { role, route: SHEET_ROUTE, sheet: 'open' },
      slot: true,
      file: `dashboard/${role}-${routeSlug(SHEET_ROUTE)}-sheet-open.html`,
    });
  }
  for (const { role, route } of DRILL_DOWN_FAMILIES) {
    variants.push({
      name: 'dashboard',
      attrs: { role, route },
      slot: true,
      file: `dashboard/${role}-${routeSlug(route)}.html`,
    });
  }
  return variants;
}

export function customerVariants(): ShellVariant[] {
  return getCustomerNavItems(FIXTURE_TENANT_SLUG).map((item) => {
    const tab = item.href.split('/').pop() ?? 'home';
    const key = tab === 'my-account' ? 'home' : tab;
    return {
      name: 'customer',
      attrs: { tab: key },
      slot: true,
      file: `customer/${key}.html`,
    };
  });
}

export const HOTSITE_SESSION_STATES = ['loading', 'signed-out', 'customer', 'staff'] as const;
export type HotsiteSessionState = (typeof HOTSITE_SESSION_STATES)[number];

// A tenant other than the default one only needs the sessions its journeys show.
const TENANT_SESSION_STATES: Readonly<
  Record<Exclude<HotsiteTenantKey, 'default'>, readonly HotsiteSessionState[]>
> = {
  studio: ['signed-out', 'customer'],
};

// The hotsite page frame: the tenant layout's root, the header in one session state, the page
// content, the footer.
export function hotsiteVariants(): ShellVariant[] {
  const defaults = HOTSITE_SESSION_STATES.map((state): ShellVariant => ({
    name: 'hotsite',
    attrs: { state },
    slot: true,
    file: `hotsite/${state}.html`,
  }));
  const tenants = Object.entries(TENANT_SESSION_STATES).flatMap(([tenant, states]) =>
    states.map((state): ShellVariant => ({
      name: 'hotsite',
      attrs: { state, tenant },
      slot: true,
      file: `hotsite/${tenant}-${state}.html`,
    })),
  );
  return [...defaults, ...tenants];
}

export function allVariants(): ShellVariant[] {
  return [...dashboardVariants(), ...customerVariants(), ...hotsiteVariants()];
}
