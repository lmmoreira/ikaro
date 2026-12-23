// @vitest-environment jsdom
// Spike Q4: all ten hotsite modules rendered to static HTML from typed fixtures (no cast), one capture each.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HotsiteBusinessInfoResponse, HotsiteServiceResponse } from '@ikaro/types';
import { DEFAULT_HOTSITE_BRANDING } from '@/features/platform/hotsite/default-branding';
import { applyBranding } from '@/features/platform/hotsite/apply-branding';
import { hotsiteServiceBookingDefaults } from '@/test-utils';
import { AboutModule } from '@/shells/hotsite/components/AboutModule';
import { BookingCtaModule } from '@/shells/hotsite/components/BookingCtaModule';
import { ContactModule } from '@/shells/hotsite/components/ContactModule';
import { ContentBlockModule } from '@/shells/hotsite/components/ContentBlockModule';
import { GalleryModule } from '@/shells/hotsite/components/GalleryModule';
import { HeroModule } from '@/shells/hotsite/components/HeroModule';
import { LeadFormModule } from '@/shells/hotsite/components/LeadFormModule';
import { ServiceListModule } from '@/shells/hotsite/components/ServiceListModule';
import { TestimonialsModule } from '@/shells/hotsite/components/TestimonialsModule';
import { TrialSignupCtaModule } from '@/shells/hotsite/components/TrialSignupCtaModule';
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
const SLUG = 'lava-rapido';

function emit(name: string, html: string): void {
  writeFileSync(
    path.join(OUT, `hotsite-module-${name}.html`),
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root" style="${STYLE}">${html}</div></body></html>`,
  );
}

const IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#93c5fd"/></svg>',
)}`;

const BUSINESS: HotsiteBusinessInfoResponse = {
  phone: '+5511999990000',
  email: 'oi@lavarapido.example',
  address: null,
  socialLinks: null,
};

function service(id: string, name: string): HotsiteServiceResponse {
  return {
    id,
    name,
    description: 'Lavagem externa e interna',
    price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
    durationMinutes: 60,
    loyaltyPointsValue: 10,
    requiresPickupAddress: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...hotsiteServiceBookingDefaults,
  };
}

const CASES: ReadonlyArray<readonly [string, () => React.JSX.Element]> = [
  [
    'hero',
    () => (
      <HeroModule
        slug={SLUG}
        tenantBrand={{ name: 'Lava Rápido' }}
        data={{
          variant: 'centered',
          title: 'Seu carro brilhando',
          subtitle: 'Agende online',
          ctaLabel: 'Agendar',
          ctaTarget: 'booking-form',
        }}
      />
    ),
  ],
  [
    'about',
    () => (
      <AboutModule
        slug={SLUG}
        data={{
          title: 'Sobre nós',
          body: 'Somos uma empresa **familiar**.',
          imagePosition: 'right',
          imageUrl: IMAGE,
        }}
      />
    ),
  ],
  [
    'booking-cta',
    () => (
      <BookingCtaModule
        slug={SLUG}
        data={{
          title: 'Pronto para agendar?',
          subtitle: 'Escolha o melhor horário',
          ctaLabel: 'Agendar',
        }}
      />
    ),
  ],
  [
    'contact',
    () => (
      <ContactModule
        slug={SLUG}
        business={BUSINESS}
        data={{
          title: 'Fale conosco',
          showAddress: false,
          showPhone: true,
          showWhatsapp: false,
          showEmail: true,
          showMap: false,
        }}
      />
    ),
  ],
  [
    'content-block',
    () => (
      <ContentBlockModule
        slug={SLUG}
        data={{
          variant: 'trust-grid',
          title: 'Por que nos escolher',
          items: [
            { label: 'Produtos premium', description: 'Linha profissional' },
            { label: 'Equipe treinada' },
          ],
        }}
      />
    ),
  ],
  [
    'gallery',
    () => (
      <GalleryModule
        slug={SLUG}
        data={{
          title: 'Galeria',
          layout: 'grid',
          maxVisible: 4,
          images: [
            { url: IMAGE, caption: 'Antes', source: 'upload' },
            { url: IMAGE, caption: 'Depois', source: 'upload' },
          ],
        }}
      />
    ),
  ],
  [
    'lead-form',
    () => (
      <LeadFormModule
        slug={SLUG}
        data={{
          title: 'Peça um orçamento',
          subtitle: 'Respondemos em até um dia',
          ctaLabel: 'Solicitar',
        }}
      />
    ),
  ],
  [
    'service-list',
    () => (
      <ServiceListModule
        slug={SLUG}
        data={{ title: 'Serviços', showPrices: true, showPoints: true, layout: 'grid' }}
        services={[service('s-1', 'Lavagem Completa'), service('s-2', 'Polimento')]}
      />
    ),
  ],
  [
    'testimonials',
    () => (
      <TestimonialsModule
        slug={SLUG}
        data={{
          title: 'Clientes',
          layout: 'grid',
          items: [
            { authorName: 'Ana Souza', text: 'Atendimento excelente.', rating: 5 },
            { authorName: 'Bruno Lima', text: 'Carro como novo.', rating: 4 },
          ],
        }}
      />
    ),
  ],
  [
    'trial-signup-cta',
    () => (
      <TrialSignupCtaModule
        data={{ title: 'Teste grátis', subtitle: 'Comece hoje', ctaLabel: 'Criar conta' }}
      />
    ),
  ],
];

describe('spike: every hotsite module from typed fixtures', () => {
  it.each(CASES)('renders %s', (name, build) => {
    const { container } = render(<Providers client={makeClient()}>{build()}</Providers>);
    expect(container.textContent?.trim().length ?? 0).toBeGreaterThan(0);
    emit(name, container.innerHTML);
  });
});
