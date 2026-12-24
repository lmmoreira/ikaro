import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import type {
  HotsiteBusinessInfoResponse,
  HotsiteNavigationItem,
  SessionResponse,
} from '@ikaro/types';
import { CustomerShell } from '@/features/customer/components/CustomerShell';
import { DashboardShell } from '@/shells/dashboard/components/DashboardShell';
import { Footer } from '@/shells/hotsite/components/Footer';
import { HotsiteAuthBar } from '@/shells/hotsite/components/HotsiteAuthBar';
import { FIXTURE_TENANT_NAME, FIXTURE_TENANT_SLUG, Providers, makeQueryClient } from './harness';
import { setPathname } from './navigation-mock';
import { type ShellVariant, allVariants } from './variants';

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

// `app/[slug]/layout.tsx` wraps every tenant page, the hotsite and the customer account alike, in
// this root: the tenant's body font on a wrapper that also carries the `--ba-*` values (the static
// stylesheet has the defaults on `:root`). That layout is a server component the generator cannot
// render, so the wrapper is written here and `shells.spec.tsx` checks the layout still has it.
export const HOTSITE_ROOT_ID = 'hotsite-root';
export const HOTSITE_ROOT_FONT = 'var(--ba-body-font)';

function HotsiteRoot({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return (
    <div id={HOTSITE_ROOT_ID} style={{ fontFamily: HOTSITE_ROOT_FONT }}>
      {children}
    </div>
  );
}

const HOTSITE_NAVIGATION: HotsiteNavigationItem[] = [
  { label: 'Início', target: 'home' },
  { label: 'Serviços', target: 'service-list' },
  { label: 'Sobre', target: 'about' },
];

const HOTSITE_BUSINESS: HotsiteBusinessInfoResponse = {
  phone: '+5511999990000',
  email: 'oi@lavarapido.example',
  address: null,
  socialLinks: null,
};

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

function dashboardHtml(variant: ShellVariant): string {
  const { role, route, sheet } = variant.attrs;
  setPathname(route);
  stubFetch(null);
  const { container } = render(
    <Providers client={makeQueryClient()}>
      <DashboardShell
        tenantName={FIXTURE_TENANT_NAME}
        tenantSlug={FIXTURE_TENANT_SLUG}
        userName={USER_NAME}
        role={role === 'staff' ? 'STAFF' : 'MANAGER'}
        leadFormEnabled
        lockedFeatures={[]}
        operational
        isPlatformOwner={role === 'owner'}
      >
        <div data-ds-slot="" />
      </DashboardShell>
    </Providers>,
  );
  if (sheet === 'open') fireEvent.click(screen.getByRole('button', { name: /mais/i }));
  return container.innerHTML;
}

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
  setPathname(`/${FIXTURE_TENANT_SLUG}`);
  stubFetch(state === 'loading' ? null : SESSIONS[state]);
  const { container } = render(
    <Providers client={makeQueryClient()}>
      <HotsiteRoot>
        <HotsiteAuthBar
          slug={FIXTURE_TENANT_SLUG}
          logoUrl=""
          tenantName={FIXTURE_TENANT_NAME}
          navigation={HOTSITE_NAVIGATION}
        />
        <div data-ds-slot="" />
        <Footer
          slug={FIXTURE_TENANT_SLUG}
          tenantName={FIXTURE_TENANT_NAME}
          logoUrl=""
          data={{ tagline: 'Seu carro brilhando', showWhatsapp: false }}
          business={HOTSITE_BUSINESS}
        />
      </HotsiteRoot>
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
