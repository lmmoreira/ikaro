import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FeatureKey } from '@ikaro/types';
import { ALL_FEATURES, featureForPath } from '@/shared/lib/billing/feature-registry';
import {
  DASHBOARD_NAV,
  resolveDashboardNav,
  type DashboardNav,
  type DashboardNavRole,
} from './dashboard-nav';

const DASHBOARD_APP_DIR = path.resolve(__dirname, '../../../app/dashboard');
const ROLES: readonly DashboardNavRole[] = ['STAFF', 'MANAGER'];
const LOCK_SETS: readonly (readonly FeatureKey[])[] = [[], ...ALL_FEATURES.map((f) => [f])];

function resolve(
  role: DashboardNavRole,
  leadFormEnabled = false,
  lockedFeatures: readonly FeatureKey[] = [],
): DashboardNav {
  return resolveDashboardNav({ role, lockedFeatures, toggles: { leadForm: leadFormEnabled } });
}

// A route group, `(name)`, is a folder that adds nothing to the URL, so a section's page can sit
// directly in the section or in one of its groups.
function hasPage(sectionDir: string): boolean {
  if (existsSync(path.join(sectionDir, 'page.tsx'))) return true;
  return readdirSync(sectionDir, { withFileTypes: true }).some(
    (entry) =>
      entry.isDirectory() &&
      entry.name.startsWith('(') &&
      existsSync(path.join(sectionDir, entry.name, 'page.tsx')),
  );
}

const hrefs = (items: readonly { href: string }[]) => items.map(({ href }) => href);

describe('the dashboard navigation registry', () => {
  it('points every item at a real dashboard page', () => {
    for (const { href } of DASHBOARD_NAV) {
      const sectionDir = path.join(DASHBOARD_APP_DIR, href.replace('/dashboard/', ''));

      expect(hasPage(sectionDir), `${href} has no page.tsx`).toBe(true);
    }
  });

  it('lists each item once', () => {
    expect(new Set(hrefs(DASHBOARD_NAV)).size).toBe(DASHBOARD_NAV.length);
  });

  it('draws every item on at least one surface and for at least one role', () => {
    for (const { href, surfaces, roles } of DASHBOARD_NAV) {
      expect(Object.values(surfaces).some(Boolean), `${href} appears nowhere`).toBe(true);
      expect(roles.length, `${href} is for no role`).toBeGreaterThan(0);
    }
  });
});

describe('resolveDashboardNav: locking comes from the route registry, never from the item', () => {
  // Looped over every feature the registry knows: an item is locked exactly when the feature its
  // route belongs to is locked, so a new feature or item is covered without a new case.
  it.each(ALL_FEATURES)(
    'locks exactly the items whose route needs %s when it is locked',
    (feature) => {
      const nav = resolve('MANAGER', true, [feature]);
      const items = [...nav.sidebarMain, ...nav.sidebarManager, ...nav.bottomTabs];

      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.locked, item.href).toBe(featureForPath(item.href) === feature);
      }
    },
  );

  it('locks nothing for a tenant that holds every feature', () => {
    const nav = resolve('MANAGER', true);

    expect([...nav.sidebarMain, ...nav.sidebarManager].some((item) => item.locked)).toBe(false);
  });
});

describe('resolveDashboardNav: where each item appears', () => {
  it('keeps the four core items in the sidebar and the bottom bar, in order, for both roles', () => {
    const core = [
      '/dashboard/bookings',
      '/dashboard/schedule',
      '/dashboard/services',
      '/dashboard/loyalty',
    ];

    for (const role of ROLES) {
      const nav = resolve(role, true);

      expect(hrefs(nav.bottomTabs)).toEqual(core);
      expect(hrefs(nav.sidebarMain)).toEqual([...core, '/dashboard/leads']);
    }
  });

  // Negative guarantees: these hold by construction, so each is pinned.
  it('never puts Leads or a manager item in the bottom bar', () => {
    for (const role of ROLES) {
      for (const locked of LOCK_SETS) {
        const nav = resolve(role, true, locked);

        expect(hrefs(nav.bottomTabs)).not.toContain('/dashboard/leads');
        expect(nav.bottomTabs.every((item) => item.group === 'main')).toBe(true);
      }
    }
  });

  it('shows the manager items to a manager only, in the sidebar and in the sheet', () => {
    const manager = [
      '/dashboard/resources',
      '/dashboard/team',
      '/dashboard/settings',
      '/dashboard/hotsite',
      '/dashboard/billing',
    ];
    const asManager = resolve('MANAGER');
    const asStaff = resolve('STAFF', true);

    expect(hrefs(asManager.sidebarManager)).toEqual(manager);
    expect(hrefs(asManager.sheetManager)).toEqual(manager);
    expect(asStaff.sidebarManager).toEqual([]);
    expect(asStaff.sheetManager).toEqual([]);
  });

  it('puts Leads in the sidebar and in the sheet, for either role, never in the manager section', () => {
    for (const role of ROLES) {
      const nav = resolve(role, true);

      expect(hrefs(nav.sheetMain)).toEqual(['/dashboard/leads']);
      expect(hrefs(nav.sidebarManager)).not.toContain('/dashboard/leads');
      expect(hrefs(nav.sheetManager)).not.toContain('/dashboard/leads');
    }
  });

  it('keeps the test ids the E2E specs click', () => {
    const nav = resolve('MANAGER', true);
    const ids = Object.fromEntries(
      [...nav.sidebarMain, ...nav.sidebarManager].map((item) => [item.href, item.testId]),
    );

    expect(ids['/dashboard/leads']).toBe('sidebar-nav-leads');
    expect(ids['/dashboard/resources']).toBe('sidebar-nav-resources');
    expect(ids['/dashboard/billing']).toBe('sidebar-nav-billing');
  });
});

describe('resolveDashboardNav: the Assinatura entry (M26-S27)', () => {
  it('is a manager-only entry in the sidebar and the sheet, with no bottom tab', () => {
    const entry = DASHBOARD_NAV.find((item) => item.href === '/dashboard/billing');

    expect(entry?.roles).toEqual(['MANAGER']);
    expect(entry?.surfaces).toEqual({ sidebar: true, bottomTab: false, sheet: true });
    expect(hrefs(resolve('MANAGER').bottomTabs)).not.toContain('/dashboard/billing');
  });

  it('is never shown to staff on any surface, whatever the toggles and locks', () => {
    for (const locked of LOCK_SETS) {
      for (const leadForm of [false, true]) {
        const nav = resolve('STAFF', leadForm, locked);
        const all = [...nav.sidebarMain, ...nav.sidebarManager, ...nav.bottomTabs];
        const sheet = [...nav.sheetMain, ...nav.sheetManager];

        expect(hrefs([...all, ...sheet])).not.toContain('/dashboard/billing');
      }
    }
  });

  it('is never locked: no feature owns the route, so a suspended manager can still open it', () => {
    for (const locked of LOCK_SETS) {
      const entry = resolve('MANAGER', true, locked).sidebarManager.find(
        (item) => item.href === '/dashboard/billing',
      );

      expect(entry?.locked).toBe(false);
    }
    expect(featureForPath('/dashboard/billing')).toBeNull();
  });
});

describe('resolveDashboardNav: the operational flag', () => {
  it('defaults to true and carries a suspended tenant through', () => {
    const base = { role: 'MANAGER', lockedFeatures: [], toggles: { leadForm: false } } as const;

    expect(resolveDashboardNav(base).operational).toBe(true);
    expect(resolveDashboardNav({ ...base, operational: false }).operational).toBe(false);
  });
});

describe('resolveDashboardNav: a suspended tenant (UC-121)', () => {
  const suspended = (lockedFeatures: readonly FeatureKey[] = []): DashboardNav =>
    resolveDashboardNav({
      role: 'MANAGER',
      lockedFeatures,
      toggles: { leadForm: true },
      operational: false,
    });

  const everyItem = (nav: DashboardNav) => [
    ...nav.sidebarMain,
    ...nav.sidebarManager,
    ...nav.bottomTabs,
    ...nav.sheetMain,
    ...nav.sheetManager,
  ];

  it('disables every item but the subscription page, on every surface', () => {
    const nav = suspended();

    for (const item of everyItem(nav)) {
      expect(item.disabled, `${item.href} on a suspended tenant`).toBe(
        item.href !== '/dashboard/billing',
      );
    }
    expect(everyItem(nav).some((item) => item.href === '/dashboard/billing')).toBe(true);
  });

  it('keeps the subscription page reachable even while features are locked', () => {
    for (const locked of LOCK_SETS) {
      const billing = suspended(locked).sidebarManager.find(
        (item) => item.href === '/dashboard/billing',
      );

      expect(billing?.disabled).toBe(false);
    }
  });

  it('never draws a disabled item locked, whatever the access answer lists as not held', () => {
    for (const locked of LOCK_SETS) {
      for (const item of everyItem(suspended(locked))) {
        expect(item.locked && item.disabled, `${item.href} locked and disabled`).toBe(false);
      }
    }
    expect(
      everyItem(suspended([...ALL_FEATURES])).filter((item) => item.disabled && item.locked),
    ).toEqual([]);
  });

  it('disables nothing for an operational tenant, whatever it is locked out of', () => {
    for (const locked of LOCK_SETS) {
      expect(everyItem(resolve('MANAGER', true, locked)).some((item) => item.disabled)).toBe(false);
    }
  });

  it('names the one reachable item in the registry, so no component has to', () => {
    expect(
      DASHBOARD_NAV.filter((entry) => entry.reachableWhenSuspended).map(({ href }) => href),
    ).toEqual(['/dashboard/billing']);
  });
});

describe('resolveDashboardNav: Leads has three states', () => {
  const leads = (nav: DashboardNav) => nav.sidebarMain.find((i) => i.href === '/dashboard/leads');

  it.each(ROLES)('is shown when the lead form is entitled and switched on (%s)', (role) => {
    expect(leads(resolve(role, true))).toMatchObject({ locked: false });
  });

  it.each(ROLES)('is hidden when the lead form is entitled and switched off (%s)', (role) => {
    expect(leads(resolve(role, false))).toBeUndefined();
    expect(resolve(role, false).sheetMain).toEqual([]);
  });

  it.each(ROLES)(
    'is shown locked when the tenant is not entitled, whatever the switch says (%s)',
    (role) => {
      for (const switchedOn of [true, false]) {
        const nav = resolve(role, switchedOn, ['LEAD_FORM']);

        expect(leads(nav)).toMatchObject({ locked: true });
        expect(nav.sheetMain).toHaveLength(1);
      }
    },
  );
});

describe('resolveDashboardNav: the "Mais" sheet', () => {
  it('exists for a manager whatever happens to the toggled modules', () => {
    for (const locked of LOCK_SETS) {
      expect(resolve('MANAGER', false, locked).hasSheet).toBe(true);
      expect(resolve('MANAGER', true, locked).hasSheet).toBe(true);
    }
  });

  it('exists for staff only while Leads is shown or locked', () => {
    expect(resolve('STAFF', false).hasSheet).toBe(false);
    expect(resolve('STAFF', true).hasSheet).toBe(true);
    expect(resolve('STAFF', false, ['LEAD_FORM']).hasSheet).toBe(true);
    expect(resolve('STAFF', false, ['BOOKING']).hasSheet).toBe(false);
  });
});

describe('resolveDashboardNav: "Somente Ikaro", the platform owner\'s own section (M26-S42)', () => {
  const PLATFORM = ['/dashboard/platform/accounts', '/dashboard/platform/prices'];
  const resolveAs = (role: DashboardNavRole, isPlatformOwner?: boolean) =>
    resolveDashboardNav({
      role,
      lockedFeatures: [],
      toggles: { leadForm: true },
      isPlatformOwner,
    });

  it('shows Contas then Preços, in the sidebar and in the "Mais" sheet, to the owner\'s manager', () => {
    const nav = resolveAs('MANAGER', true);

    expect(hrefs(nav.sidebarPlatform)).toEqual(PLATFORM);
    expect(hrefs(nav.sheetPlatform)).toEqual(PLATFORM);
  });

  it('never puts them on the bottom bar or in another group', () => {
    const nav = resolveAs('MANAGER', true);

    for (const href of PLATFORM) {
      expect(hrefs(nav.bottomTabs)).not.toContain(href);
      expect(hrefs([...nav.sidebarMain, ...nav.sidebarManager])).not.toContain(href);
      expect(hrefs([...nav.sheetMain, ...nav.sheetManager])).not.toContain(href);
    }
  });

  it.each([
    ['a manager of another tenant', 'MANAGER', false],
    ['a manager whose owner read failed (unknown)', 'MANAGER', undefined],
    ['staff of the owner tenant', 'STAFF', true],
    ['staff of another tenant', 'STAFF', false],
  ] as const)('NEGATIVE: shows nothing to %s, on any surface', (_who, role, isPlatformOwner) => {
    const nav = resolveAs(role, isPlatformOwner);

    expect(nav.sidebarPlatform).toEqual([]);
    expect(nav.sheetPlatform).toEqual([]);
    for (const href of PLATFORM) {
      expect(
        hrefs([...nav.sidebarMain, ...nav.sidebarManager, ...nav.bottomTabs, ...nav.sheetMain]),
      ).not.toContain(href);
    }
  });

  it('draws them disabled while the tenant is suspended, like every page but billing', () => {
    const nav = resolveDashboardNav({
      role: 'MANAGER',
      lockedFeatures: [],
      toggles: { leadForm: true },
      isPlatformOwner: true,
      operational: false,
    });

    expect(nav.sidebarPlatform.every((item) => item.disabled)).toBe(true);
  });

  it('points at routes no feature owns, so they are never locked', () => {
    const nav = resolveDashboardNav({
      role: 'MANAGER',
      lockedFeatures: ALL_FEATURES,
      toggles: { leadForm: true },
      isPlatformOwner: true,
    });

    expect(nav.sidebarPlatform.some((item) => item.locked)).toBe(false);
  });
});
