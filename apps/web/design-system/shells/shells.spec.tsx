// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { getCustomerNavItems } from '@/features/customer/components/customer-nav-items';
import {
  DASHBOARD_NAV,
  resolveDashboardNav,
  type DashboardNavRole,
} from '@/shells/dashboard/model/dashboard-nav';
import { FIXTURE_TENANT_SLUG } from './harness';
import {
  HOTSITE_ROOT_FONT,
  HOTSITE_ROOT_ID,
  PINNED_YEAR,
  SLOT_MARKER,
  type ShellFile,
  renderShellFiles,
} from './render-shells';
import { DRILL_DOWN_FAMILIES, allVariants, isDrillDown, type ShellVariant } from './variants';

vi.mock('next/navigation', async () => (await import('./navigation-mock')).navigationMock);

let files = new Map<string, string>();

beforeAll(async () => {
  files = new Map((await renderShellFiles()).map((file: ShellFile) => [file.path, file.content]));
}, 120_000);

function document(variant: ShellVariant): Document {
  const html = (files.get(variant.file) ?? '').replace(SLOT_MARKER, '');
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
}

function hrefs(root: ParentNode): string[] {
  return Array.from(
    root.querySelectorAll('a[href]'),
    (anchor) => anchor.getAttribute('href') ?? '',
  );
}

const dashboard = (): ShellVariant[] => allVariants().filter((v) => v.name === 'dashboard');
// A top-level page and the open sheet draw the bottom bar and mark one nav item; a drill-down page
// draws neither (the next block states what it does draw).
const topLevel = (): ShellVariant[] => dashboard().filter((v) => !isDrillDown(v));
const NAV_ROLE: Record<string, DashboardNavRole> = {
  manager: 'MANAGER',
  owner: 'MANAGER',
  staff: 'STAFF',
};

describe('the variant matrix', () => {
  it('writes one file per variant, with unique files and unique attribute sets', () => {
    const variants = allVariants();
    expect(new Set(variants.map((v) => v.file)).size).toBe(variants.length);
    expect(new Set(variants.map((v) => `${v.name} ${JSON.stringify(v.attrs)}`)).size).toBe(
      variants.length,
    );
    for (const variant of variants) expect(files.has(variant.file), variant.file).toBe(true);
  });

  it('lists every variant in the manifest', () => {
    const manifest = JSON.parse(files.get('shells.manifest.json') ?? '{}') as {
      variants: { file: string }[];
    };
    expect(manifest.variants.map((v) => v.file)).toEqual(allVariants().map((v) => v.file));
  });
});

describe('dashboard variants', () => {
  it.each(topLevel().map((v) => [v.file, v] as const))(
    '%s has the landmarks, one content slot and the role navigation',
    (_file, variant) => {
      const content = files.get(variant.file) ?? '';
      expect(content.split(SLOT_MARKER)).toHaveLength(2);
      const doc = document(variant);
      for (const selector of ['aside nav', 'header', 'main', 'nav.fixed']) {
        expect(doc.querySelector(selector), selector).not.toBeNull();
      }
      const { role, route } = variant.attrs;
      const expected = DASHBOARD_NAV.filter(
        (entry) =>
          entry.roles.includes(NAV_ROLE[role]) &&
          entry.surfaces.sidebar &&
          (entry.ownerOnly !== true || role === 'owner'),
      ).map((entry) => entry.href);
      const sidebar = doc.querySelector('aside') as HTMLElement;
      const sidebarNav = hrefs(sidebar).filter((href) => href.startsWith('/dashboard/'));
      // The scheduling-exceptions entry is composed by the shell outside the registry.
      expect(sidebarNav.filter((href) => !href.includes('scheduling-exceptions'))).toEqual(
        expected,
      );
      const active = Array.from(sidebar.querySelectorAll('a')).filter((a) =>
        a.className.includes('bg-blue-600'),
      );
      expect(active.map((a) => a.getAttribute('href'))).toEqual([route]);
      // The current page is announced as well: exactly one sidebar item, the variant's route.
      const current = Array.from(sidebar.querySelectorAll('a[aria-current="page"]'));
      expect(current.map((a) => a.getAttribute('href'))).toEqual([route]);
      expect(doc.querySelector('header h1')?.textContent?.trim()).toBeTruthy();
    },
  );

  it('gives staff no manager-only entries and the manager no platform-owner section', () => {
    const staff = hrefs(
      document(find('dashboard', { role: 'staff', route: '/dashboard/bookings' })),
    );
    const manager = hrefs(
      document(find('dashboard', { role: 'manager', route: '/dashboard/bookings' })),
    );
    const owner = hrefs(
      document(find('dashboard', { role: 'owner', route: '/dashboard/platform/accounts' })),
    );
    expect(staff).not.toContain('/dashboard/team');
    expect(staff).not.toContain('/dashboard/settings');
    expect(manager).toContain('/dashboard/team');
    expect(manager).not.toContain('/dashboard/platform/accounts');
    expect(owner).toContain('/dashboard/platform/accounts');
    expect(owner).toContain('/dashboard/platform/prices');
  });

  it('builds the sheet from the resolved navigation of the role', () => {
    const nav = resolveDashboardNav({
      role: 'MANAGER',
      lockedFeatures: [],
      toggles: { leadForm: true },
    });
    expect(nav.hasSheet).toBe(true);
    const open = document(
      find('dashboard', { role: 'manager', route: '/dashboard/bookings', sheet: 'open' }),
    );
    const panel = open.querySelector('[data-testid="more-sheet-panel"]') as HTMLElement;
    // The sheet is a dialog on the shared `ui/dialog`: Radix portals it, so it is the serialiser that
    // brings it (and its overlay) into the file, after the page and not inside it.
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.getAttribute('data-state')).toBe('open');
    expect(open.querySelector('[data-testid="more-sheet-overlay"]')).not.toBeNull();
    expect(
      open.querySelector('[data-slot="dashboard-shell"] [data-testid="more-sheet-panel"]'),
    ).toBeNull();
    // The modal layer's own markers describe the moment of capture, not the component.
    expect(open.querySelector('[data-radix-focus-guard]')).toBeNull();
    expect(open.querySelector('[data-aria-hidden]')).toBeNull();
    expect(open.querySelector('[aria-hidden="true"][data-slot="dashboard-shell"]')).toBeNull();
    const sheetHrefs = hrefs(panel);
    for (const item of [...nav.sheetMain, ...nav.sheetManager]) {
      expect(sheetHrefs, item.href).toContain(item.href);
    }
  });

  it('draws no sheet in a variant that is not the open one (a closed dialog is not mounted)', () => {
    for (const variant of dashboard().filter((v) => v.attrs.sheet === undefined)) {
      const doc = document(variant);
      expect(doc.querySelector('[data-testid="more-sheet-panel"]'), variant.file).toBeNull();
      expect(doc.querySelector('[data-testid="more-sheet-overlay"]'), variant.file).toBeNull();
    }
  });

  it('has exactly one content slot in an open-sheet variant, and the sheet follows it', () => {
    for (const variant of dashboard().filter((v) => v.attrs.sheet === 'open')) {
      const content = files.get(variant.file) ?? '';
      expect(content.split(SLOT_MARKER), variant.file).toHaveLength(2);
      expect(content.indexOf('more-sheet-panel'), variant.file).toBeGreaterThan(
        content.indexOf(SLOT_MARKER),
      );
    }
  });

  it('opens the sheet for the staff role too (the toggled leads module gives it items)', () => {
    const open = document(
      find('dashboard', { role: 'staff', route: '/dashboard/bookings', sheet: 'open' }),
    );
    const panel = open.querySelector('[data-testid="more-sheet-panel"]') as HTMLElement;
    expect(panel.getAttribute('data-state')).toBe('open');
    expect(hrefs(panel)).toContain('/dashboard/leads');
  });
});

describe('drill-down variants', () => {
  const variants = (): ShellVariant[] => dashboard().filter(isDrillDown);

  it('has one variant per family fixture, with a unique file', () => {
    expect(variants().map((v) => `${v.attrs.role} ${v.attrs.route}`)).toEqual(
      DRILL_DOWN_FAMILIES.map((f) => `${f.role} ${f.route}`),
    );
    expect(new Set(variants().map((v) => v.file)).size).toBe(variants().length);
  });

  it.each(DRILL_DOWN_FAMILIES.map((f) => [`${f.role} ${f.family}`, f] as const))(
    '%s draws no bottom bar, a title and its back link',
    (_name, family) => {
      const variant = find('dashboard', { role: family.role, route: family.route });
      const content = files.get(variant.file) ?? '';
      expect(content.split(SLOT_MARKER)).toHaveLength(2);
      const doc = document(variant);
      expect(doc.querySelector('nav.fixed'), 'bottom nav').toBeNull();
      expect(doc.querySelector('header h1')?.textContent?.trim()).toBeTruthy();
      expect(doc.querySelector('[data-testid="topbar-back-button"]')).not.toBeNull();
      // The sidebar stays: only the bottom bar is a top-level-page affordance.
      expect(doc.querySelector('aside nav')).not.toBeNull();
    },
  );

  it('keeps the bottom bar on a top-level page (the contrast the drill-down is defined against)', () => {
    expect(
      document(find('dashboard', { role: 'manager', route: '/dashboard/bookings' })).querySelector(
        'nav.fixed',
      ),
    ).not.toBeNull();
  });
});

describe('the team variants', () => {
  const manager = (route: string): Document =>
    document(find('dashboard', { role: 'manager', route }));
  const badge = (doc: Document): string | undefined =>
    doc.querySelector('header [data-testid="topbar-status-badge"]')?.textContent?.trim();

  it('gives the deactivate page its back link and title and no bottom bar', () => {
    const doc = manager('/dashboard/team/staff-1/deactivate');
    expect(doc.querySelector('[data-testid="topbar-back-button"]')?.getAttribute('href')).toBe(
      '/dashboard/team',
    );
    expect(doc.querySelector('header h1')?.textContent).toBe('Desativar membro');
    expect(doc.querySelector('nav.fixed')).toBeNull();
  });

  it('gives the team list its invite action, and no other list one', () => {
    const invite = (doc: Document): string[] =>
      hrefs(doc.querySelector('header') as HTMLElement).filter((href) => href.endsWith('/invite'));
    expect(invite(manager('/dashboard/team'))).toEqual(['/dashboard/team/invite']);
    expect(invite(manager('/dashboard/bookings'))).toEqual([]);
  });

  it('draws the role badge on the invite form and the member detail', () => {
    expect(badge(manager('/dashboard/team/invite'))).toBe('Equipe');
    expect(badge(manager('/dashboard/team/staff-1'))).toBe('Equipe');
    expect(badge(manager('/dashboard/team/staff-1/deactivate'))).toBeUndefined();
  });
});

describe('the skip link', () => {
  const first = (variant: ShellVariant): Element | null =>
    document(variant).querySelector('a, button, [tabindex]');

  it('is the first focusable element of every dashboard and customer variant, aimed at main', () => {
    const shells = allVariants().filter((v) => v.name !== 'hotsite');
    for (const variant of shells) {
      const link = first(variant);
      expect(link?.getAttribute('href'), variant.file).toMatch(/^#/);
      const doc = document(variant);
      const target = doc.getElementById((link?.getAttribute('href') ?? '').slice(1));
      expect(target?.tagName, variant.file).toBe('MAIN');
    }
  });

  it('is not drawn in a hotsite variant (the tenant hotsite does not change)', () => {
    for (const variant of allVariants().filter((v) => v.name === 'hotsite')) {
      expect(first(variant)?.getAttribute('href'), variant.file).not.toMatch(/^#/);
    }
  });
});

describe('customer variants', () => {
  it.each(
    allVariants()
      .filter((v) => v.name === 'customer')
      .map((v) => [v.file, v] as const),
  )('%s carries the customer navigation with the variant tab active', (_file, variant) => {
    const content = files.get(variant.file) ?? '';
    expect(content.split(SLOT_MARKER)).toHaveLength(2);
    const doc = document(variant);
    const items = getCustomerNavItems(FIXTURE_TENANT_SLUG);
    const tabs = doc.querySelectorAll('nav')[0] as HTMLElement;
    expect(hrefs(tabs).filter((h) => items.some((i) => i.href === h))).toEqual(
      items.map((i) => i.href),
    );
    const active = Array.from(tabs.querySelectorAll('a')).filter((a) =>
      a.className.includes('border-blue-600'),
    );
    const tab = variant.attrs.tab;
    const expectedHref =
      tab === 'home'
        ? `/${FIXTURE_TENANT_SLUG}/my-account`
        : `/${FIXTURE_TENANT_SLUG}/my-account/${tab}`;
    expect(active.map((a) => a.getAttribute('href'))).toEqual([expectedHref]);
    const current = Array.from(doc.querySelectorAll('nav a[aria-current="page"]'));
    expect(current.map((a) => a.getAttribute('href'))).toEqual([expectedHref, expectedHref]);
    expect(doc.querySelector('header')).not.toBeNull();
    expect(doc.querySelector('main')).not.toBeNull();
  });
});

describe('hotsite variants', () => {
  const page = (state: string): Document => document(find('hotsite', { state }));
  const SKELETON = '[data-testid="hotsite-auth-bar-skeleton"]';

  it('holds the header, one content slot and the footer inside the tenant root', () => {
    for (const variant of allVariants().filter((v) => v.name === 'hotsite')) {
      const content = files.get(variant.file) ?? '';
      expect(content.split(SLOT_MARKER)).toHaveLength(2);
      const doc = document(variant);
      const root = doc.getElementById(HOTSITE_ROOT_ID) as HTMLElement;
      expect(root.style.fontFamily).toBe(HOTSITE_ROOT_FONT);
      expect(root.querySelector('[data-testid="hotsite-auth-bar"]'), variant.file).not.toBeNull();
      expect(root.querySelector('footer'), variant.file).not.toBeNull();
    }
  });

  it('draws the loading skeleton only in the loading state', () => {
    expect(page('loading').querySelector(SKELETON)).not.toBeNull();
    for (const name of ['signed-out', 'customer', 'staff']) {
      expect(page(name).querySelector(SKELETON), name).toBeNull();
    }
  });

  it('draws the session each state stands for', () => {
    expect(page('signed-out').querySelector('[data-testid="hotsite-login-link"]')).not.toBeNull();
    expect(
      page('customer').querySelector('[data-testid="hotsite-customer-logout-link"]'),
    ).not.toBeNull();
    expect(
      page('staff').querySelector('[data-testid="hotsite-staff-authenticated-link"]'),
    ).not.toBeNull();
  });

  it('draws the studio tenant in its variants, and only there', () => {
    for (const state of ['signed-out', 'customer']) {
      const studio = document(find('hotsite', { state, tenant: 'studio' }));
      expect(studio.querySelector('[data-testid="hotsite-auth-bar"]')?.innerHTML).toContain(
        'vitta-studio',
      );
      const footer = studio.querySelector('footer')?.textContent ?? '';
      expect(footer).toContain('Vitta Studio');
      expect(footer).toContain('Movimento com cuidado e atenção');
      expect(page(state).querySelector('footer')?.textContent).not.toContain('Vitta');
    }
  });

  it('prints the pinned year in the footer', () => {
    expect(page('signed-out').querySelector('footer')?.textContent).toContain(`© ${PINNED_YEAR}`);
  });
});

describe('the tenant root the customer and hotsite variants stand in for', () => {
  const layout = readFileSync(join(__dirname, '..', '..', 'app', '[slug]', 'layout.tsx'), 'utf8');

  it('is still what the tenant layout renders', () => {
    expect(layout).toContain(`id="${HOTSITE_ROOT_ID}"`);
    expect(layout).toContain(`fontFamily: '${HOTSITE_ROOT_FONT}'`);
  });

  it('wraps every customer variant too', () => {
    for (const variant of allVariants().filter((v) => v.name === 'customer')) {
      expect(document(variant).getElementById(HOTSITE_ROOT_ID), variant.file).not.toBeNull();
    }
  });
});

function find(name: ShellVariant['name'], attrs: Record<string, string>): ShellVariant {
  const found = allVariants().find(
    (v) => v.name === name && JSON.stringify(v.attrs) === JSON.stringify(attrs),
  );
  if (!found) throw new Error(`no variant ${name} ${JSON.stringify(attrs)}`);
  return found;
}
