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
// that supplies its own back target (a team member or a loyalty customer, written into the topbar by
// the page) has none from the bare shell: `bareBackLink` records which.
export interface DrillDownFamily {
  readonly family: string;
  readonly role: DashboardRoleKey;
  readonly route: string;
  readonly bareBackLink: boolean;
}

export const DRILL_DOWN_FAMILIES: readonly DrillDownFamily[] = [
  {
    family: 'booking-detail',
    role: 'manager',
    route: '/dashboard/bookings/booking-1',
    bareBackLink: true,
  },
  {
    family: 'booking-detail',
    role: 'staff',
    route: '/dashboard/bookings/booking-1',
    bareBackLink: true,
  },
  {
    family: 'booking-create',
    role: 'manager',
    route: '/dashboard/bookings/new',
    bareBackLink: true,
  },
  {
    family: 'recurring-detail',
    role: 'manager',
    route: '/dashboard/bookings/recurring/schedule-1',
    bareBackLink: true,
  },
  {
    family: 'recurring-create',
    role: 'manager',
    route: '/dashboard/bookings/recurring/new',
    bareBackLink: true,
  },
  {
    family: 'service-action',
    role: 'manager',
    route: '/dashboard/services/service-1/edit',
    bareBackLink: true,
  },
  {
    family: 'service-create',
    role: 'manager',
    route: '/dashboard/services/new',
    bareBackLink: true,
  },
  {
    family: 'loyalty-detail',
    role: 'manager',
    route: '/dashboard/loyalty/customer-1',
    bareBackLink: false,
  },
  { family: 'team-invite', role: 'manager', route: '/dashboard/team/invite', bareBackLink: true },
  { family: 'team-detail', role: 'manager', route: '/dashboard/team/staff-1', bareBackLink: false },
  {
    family: 'resource-create',
    role: 'manager',
    route: '/dashboard/resources/new',
    bareBackLink: true,
  },
  {
    family: 'resource-detail',
    role: 'manager',
    route: '/dashboard/resources/resource-1',
    bareBackLink: true,
  },
  {
    family: 'scheduling-exception-reschedule',
    role: 'manager',
    route: '/dashboard/scheduling-exceptions/exception-1/reschedule',
    bareBackLink: true,
  },
  {
    family: 'billing-cancel',
    role: 'manager',
    route: '/dashboard/billing/cancel',
    bareBackLink: true,
  },
  {
    family: 'billing-discard',
    role: 'manager',
    route: '/dashboard/billing/discard',
    bareBackLink: true,
  },
  {
    family: 'platform-account-action',
    role: 'owner',
    route: '/dashboard/platform/accounts/account-1/suspend',
    bareBackLink: true,
  },
];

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

// The hotsite page frame: the tenant layout's root, the header in one session state, the page
// content, the footer.
export function hotsiteVariants(): ShellVariant[] {
  return HOTSITE_SESSION_STATES.map((state): ShellVariant => ({
    name: 'hotsite',
    attrs: { state },
    slot: true,
    file: `hotsite/${state}.html`,
  }));
}

export function allVariants(): ShellVariant[] {
  return [...dashboardVariants(), ...customerVariants(), ...hotsiteVariants()];
}
