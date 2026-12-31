import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useTranslations } from 'next-intl';
import { vi } from 'vitest';
import type { SessionResponse } from '@ikaro/types';
import { CustomerShell } from '@/features/customer/components/CustomerShell';
import { normaliseIds, serialise } from '@/design-system/catalog/html/serialise';
import { MAIN_CONTENT_ID } from '@/shared/components/SkipLink';
import { DashboardShell } from '@/shells/dashboard/components/DashboardShell';
import { TopbarCreateButton } from '@/shells/dashboard/components/TopbarCreateButton';
import { DashboardTopbarStatusProvider } from '@/shells/dashboard/components/topbar-status-context';
import { FIXTURE_TENANT_NAME, FIXTURE_TENANT_SLUG, Providers, makeQueryClient } from './harness';
import { HOTSITE_TENANTS, HotsiteFrame, type HotsiteTenantKey, HotsiteRoot } from './hotsite-frame';
import { setPathname } from './navigation-mock';
import { PageTopbarStateSetter } from './page-topbar-state';
import { type ShellVariant, TOPBAR_ACTIONS, allVariants, pageTopbarStateOf } from './variants';

// Renders each shell variant with the real component from typed fixtures and serialises it. A shell
// that wraps page content is rendered around a marker element and split there, so the file holds the
// chrome before and after the content: `<opening chrome><!-- ds:slot --><closing chrome>`.

export const SLOT_MARKER = '<!-- ds:slot -->';
const SLOT_ELEMENT = '<div data-ds-slot=""></div>';

// The footer prints the current year; the output must not change on 1 January. Only `Date` is
// faked, so the timers the hotsite header waits on stay real.
export const PINNED_NOW = '2026-01-15T12:00:00.000Z';
// The topbar prints today's date in the host's timezone, so the render pins that too.
export const PINNED_TIME_ZONE = 'UTC';
export const PINNED_YEAR = 2026;

const USER_NAME = 'Camila Duarte';

export { HOTSITE_ROOT_FONT, HOTSITE_ROOT_ID } from './hotsite-frame';

const SESSIONS: Record<string, SessionResponse> = {
  'signed-out': { staff: null, customer: null },
  customer: { staff: null, customer: { customerId: 'c-1', name: 'Ana Souza' } },
  staff: { staff: { id: 's-1', name: 'Marina' }, customer: null },
};

function stubFetch(session: SessionResponse | null): void {
  // No answer yet (the loading state, and every query a shell fires that a static page cannot
  // answer, such as the billing banner): the promise never settles.
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      session === null
        ? new Promise(() => undefined)
        : Promise.resolve({ ok: true, json: () => Promise.resolve(session) }),
    ),
  );
}

function splitAtSlot(html: string, variant: ShellVariant): string {
  const parts = html.split(SLOT_ELEMENT);
  if (parts.length !== 2) {
    throw new Error(
      `${variant.file}: expected exactly one content slot, found ${parts.length - 1}`,
    );
  }
  return `${parts[0]}${SLOT_MARKER}${parts[1]}`;
}

function TopbarAction({ route }: { readonly route: string }): React.JSX.Element | null {
  const t = useTranslations('dashboard');
  const action = TOPBAR_ACTIONS[route];
  if (action === undefined) return null;
  return <TopbarCreateButton href={action.href} label={t(action.labelKey)} />;
}

function dashboardHtml(variant: ShellVariant): string {
  const { role, route, sheet } = variant.attrs;
  setPathname(route);
  stubFetch(null);
  const pageState = pageTopbarStateOf(variant);
  const { container } = render(
    <Providers client={makeQueryClient()}>
      <DashboardTopbarStatusProvider>
        <DashboardShell
          tenantName={FIXTURE_TENANT_NAME}
          tenantSlug={FIXTURE_TENANT_SLUG}
          userName={USER_NAME}
          role={role === 'staff' ? 'STAFF' : 'MANAGER'}
          leadFormEnabled
          lockedFeatures={[]}
          operational
          isPlatformOwner={role === 'owner'}
          topbarAction={<TopbarAction route={route} />}
        >
          {pageState === null ? null : <PageTopbarStateSetter state={pageState} />}
          <div data-ds-slot="" />
        </DashboardShell>
      </DashboardTopbarStatusProvider>
    </Providers>,
  );
  // The open sheet is a dialog: Radix portals it (and its overlay) to <body>, outside the container,
  // so the closed page serialises as is and the open one through the catalog's serialiser, which
  // appends the portal and drops the modal layer's scaffolding.
  // React's generated ids (the landmark names use them) are renamed in order, so the file is the same
  // on every run; `main-content` is the skip link's target and stays as written.
  if (sheet !== 'open') return normaliseIds(container.innerHTML, KEPT_IDS);
  fireEvent.click(screen.getByRole('button', { name: /mais/i }));
  return serialise(container, KEPT_IDS);
}

const KEPT_IDS: ReadonlySet<string> = new Set([MAIN_CONTENT_ID]);

function customerHtml(variant: ShellVariant): string {
  const { tab } = variant.attrs;
  setPathname(
    tab === 'home'
      ? `/${FIXTURE_TENANT_SLUG}/my-account`
      : `/${FIXTURE_TENANT_SLUG}/my-account/${tab}`,
  );
  stubFetch(null);
  const { container } = render(
    <Providers client={makeQueryClient()}>
      <HotsiteRoot>
        <CustomerShell
          tenantName={FIXTURE_TENANT_NAME}
          tenantSlug={FIXTURE_TENANT_SLUG}
          userName={USER_NAME}
        >
          <div data-ds-slot="" />
        </CustomerShell>
      </HotsiteRoot>
    </Providers>,
  );
  return container.innerHTML;
}

async function hotsiteHtml(variant: ShellVariant): Promise<string> {
  const { state } = variant.attrs;
  const tenant = HOTSITE_TENANTS[(variant.attrs.tenant ?? 'default') as HotsiteTenantKey];
  setPathname(`/${tenant.slug}`);
  stubFetch(state === 'loading' ? null : SESSIONS[state]);
  const { container } = render(
    <Providers client={makeQueryClient()}>
      <HotsiteFrame tenant={tenant}>
        <div data-ds-slot="" />
      </HotsiteFrame>
    </Providers>,
  );
  if (state === 'loading') {
    expectPresent(screen.getByTestId('hotsite-auth-bar-skeleton'));
  } else {
    await waitFor(() => {
      if (screen.queryByTestId('hotsite-auth-bar-skeleton')) throw new Error('still loading');
    });
  }
  return container.innerHTML;
}

function expectPresent(element: HTMLElement | null): void {
  if (!element) throw new Error('expected the element to be present');
}

async function renderVariant(variant: ShellVariant): Promise<string> {
  try {
    switch (variant.name) {
      case 'dashboard':
        return splitAtSlot(dashboardHtml(variant), variant);
      case 'customer':
        return splitAtSlot(customerHtml(variant), variant);
      case 'hotsite':
        return splitAtSlot(await hotsiteHtml(variant), variant);
    }
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
}

export interface ShellFile {
  readonly path: string;
  readonly content: string;
}

export interface ShellManifestEntry {
  readonly file: string;
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly slot: boolean;
}

const MANIFEST_NOTE =
  'Generated by apps/web/design-system/shells/generate-shell-files.spec.tsx. Do not edit: change the shell and run `pnpm design-system:shells`.';

// Renders every variant and returns the files under `design-system/shells/`, manifest included.
export async function renderShellFiles(): Promise<ShellFile[]> {
  const hostTimeZone = process.env.TZ;
  process.env.TZ = PINNED_TIME_ZONE;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(PINNED_NOW));
  try {
    const variants = allVariants();
    const files: ShellFile[] = [];
    for (const variant of variants) {
      files.push({ path: variant.file, content: await renderVariant(variant) });
    }
    const entries: ShellManifestEntry[] = variants.map(({ file, name, attrs, slot }) => ({
      file,
      name,
      attrs,
      slot,
    }));
    files.push({
      path: 'shells.manifest.json',
      content: `${JSON.stringify({ note: MANIFEST_NOTE, variants: entries }, null, 2)}\n`,
    });
    return files;
  } finally {
    vi.useRealTimers();
    if (hostTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = hostTimeZone;
  }
}
