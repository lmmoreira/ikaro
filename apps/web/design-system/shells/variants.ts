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
