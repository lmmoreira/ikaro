// @vitest-environment jsdom
// Spike Q4: the hotsite shell (HotsiteAuthBar header with navigation, and Footer) rendered to static HTML
// from fixtures, with /api/session stubbed for each session state the bar can show.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HotsiteNavigationItem, SessionResponse } from '@ikaro/types';
import { DEFAULT_HOTSITE_BRANDING } from '@/features/platform/hotsite/default-branding';
import { applyBranding } from '@/features/platform/hotsite/apply-branding';
import { HotsiteAuthBar } from '@/shells/hotsite/components/HotsiteAuthBar';
import { Footer } from '@/shells/hotsite/components/Footer';
import { Providers, makeClient } from './harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/lava-rapido',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ slug: 'lava-rapido' }),
}));

const OUT = path.resolve(process.cwd(), 'spike/out');
mkdirSync(OUT, { recursive: true });
const STYLE = Object.entries(applyBranding(DEFAULT_HOTSITE_BRANDING))
  .map(([key, value]) => `${key}:${value}`)
  .join(';');

function emit(name: string, html: string): void {
  writeFileSync(
    path.join(OUT, `${name}.html`),
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root" style="${STYLE}">${html}</div></body></html>`,
  );
}

const NAVIGATION: HotsiteNavigationItem[] = [
  { label: 'Início', target: 'home' },
  { label: 'Serviços', target: 'service-list' },
  { label: 'Sobre', target: 'about' },
];

function stubSession(session: SessionResponse): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(session) })),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('spike: hotsite shell from fixtures', () => {
  it('renders the skeleton while /api/session is in flight', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    const { container } = render(
      <Providers client={makeClient()}>
        <HotsiteAuthBar
          slug="lava-rapido"
          logoUrl=""
          tenantName="Lava Rápido"
          navigation={NAVIGATION}
        />
      </Providers>,
    );
    expect(screen.getByTestId('hotsite-auth-bar-skeleton')).toBeInTheDocument();
    emit('hotsite-shell-loading', container.innerHTML);
  });

  it.each([
    ['signed-out', { staff: null, customer: null }],
    ['customer', { staff: null, customer: { customerId: 'c-1', name: 'Ana Souza' } }],
    ['staff', { staff: { id: 's-1', name: 'Marina' }, customer: null }],
  ] as const)('renders the header for a %s session', async (name, session) => {
    stubSession(session);
    const { container } = render(
      <Providers client={makeClient()}>
        <HotsiteAuthBar
          slug="lava-rapido"
          logoUrl=""
          tenantName="Lava Rápido"
          navigation={NAVIGATION}
        />
      </Providers>,
    );
    await vi.waitFor(() => expect(screen.queryByTestId('hotsite-auth-bar-skeleton')).toBeNull());
    emit(`hotsite-shell-${name}`, container.innerHTML);
  });

  it('renders the footer from fixtures', () => {
    const { container } = render(
      <Providers client={makeClient()}>
        <Footer
          slug="lava-rapido"
          tenantName="Lava Rápido"
          logoUrl=""
          data={{ tagline: 'Seu carro brilhando', showWhatsapp: false }}
          business={{
            phone: '+5511999990000',
            email: 'oi@lavarapido.example',
            address: null,
            socialLinks: null,
          }}
        />
      </Providers>,
    );
    expect(container.querySelector('footer')).not.toBeNull();
    emit('hotsite-shell-footer', container.innerHTML);
  });
});
