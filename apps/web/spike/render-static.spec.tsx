// @vitest-environment jsdom
// Spike Q1 + Q4: render real screens/shells outside the app from fixtures to static HTML files.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ResourceResponse } from '@ikaro/types';
import { DEFAULT_HOTSITE_BRANDING } from '@/features/platform/hotsite/default-branding';
import { applyBranding } from '@/features/platform/hotsite/apply-branding';
import { ResourceListPage } from '@/features/booking/components/dashboard/resources/ResourceListPage';
import { DashboardShell } from '@/shells/dashboard/components/DashboardShell';
import { CustomerShell } from '@/features/customer/components/CustomerShell';
import { ContactInfoFields } from '@/features/booking/components/public/ContactInfoFields';
import { AboutModule } from '@/shells/hotsite/components/AboutModule';
import { HeroModule } from '@/shells/hotsite/components/HeroModule';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/shared/components/ui/alert-dialog';
import { Providers, makeClient, TENANT_ID } from './harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/resources',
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

// A spread keeps jsx-a11y/aria-role from reading TenantProvider's `role` prop as an ARIA role.
const MANAGER_ROLE = { role: 'MANAGER' } as const;

const OUT = path.resolve(process.cwd(), 'spike/out');
mkdirSync(OUT, { recursive: true });
function emit(name: string, html: string, style = ''): void {
  writeFileSync(
    path.join(OUT, `${name}.html`),
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root" style="${style}">${html}</div></body></html>`,
  );
}

const RESOURCES: ResourceResponse[] = [
  {
    id: 'loc-1',
    type: 'LOCATION',
    refId: null,
    name: 'Localização Principal',
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: null,
    isActive: true,
  },
  {
    id: 'staff-1',
    type: 'STAFF',
    refId: 's-1',
    name: 'Camila Duarte',
    workingHours: null,
    turnoverMinutes: 15,
    maxCapacity: null,
    isActive: true,
  },
  {
    id: 'room-1',
    type: 'ROOM',
    refId: null,
    name: 'Estúdio 1',
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: 12,
    isActive: false,
  },
];

describe('spike: render real components outside the app', () => {
  it('Q1 list screen: the real ResourceListPage + real useResources, cache seeded (no hook mock)', async () => {
    const client = makeClient([[['resources', TENANT_ID, undefined], { items: RESOURCES }]]);
    const { container } = render(
      <Providers client={client}>
        <ResourceListPage />
      </Providers>,
    );
    expect(await screen.findByText('Camila Duarte')).toBeInTheDocument();
    emit('list-screen', container.innerHTML);
  });

  it('Q1 dialog: the real alert-dialog primitive, open', async () => {
    render(
      <Providers client={makeClient()}>
        <AlertDialog open>
          <AlertDialogContent>
            <AlertDialogTitle>Desativar recurso?</AlertDialogTitle>
            <AlertDialogDescription>Ele deixa de aparecer na agenda.</AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction>Desativar</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Providers>,
    );
    expect(await screen.findByText('Desativar recurso?')).toBeInTheDocument();
    // a Radix portal renders into document.body, outside the render container
    emit('dialog', document.body.innerHTML);
  });

  it('Q1 tenant-branded hotsite step: ContactInfoFields under applyBranding(default)', () => {
    const style = Object.entries(applyBranding(DEFAULT_HOTSITE_BRANDING))
      .map(([k, v]) => `${k}:${v}`)
      .join(';');
    const { container } = render(
      <Providers client={makeClient()}>
        <div
          className="p-6"
          style={{ backgroundColor: 'var(--ba-background)', color: 'var(--ba-text)' }}
        >
          <ContactInfoFields
            contactName="Ana"
            contactEmail=""
            contactPhone=""
            phonePrefix="+55"
            fieldError={{ field: 'email', message: 'E-mail inválido' }}
            onContactNameChange={() => undefined}
            onContactEmailChange={() => undefined}
            onContactPhoneChange={() => undefined}
          />
        </div>
      </Providers>,
    );
    emit('hotsite-step', container.innerHTML, style);
  });

  it('Q4 dashboard shell: the real DashboardShell around the list screen', async () => {
    const client = makeClient([[['resources', TENANT_ID, undefined], { items: RESOURCES }]]);
    const { container } = render(
      <Providers client={client}>
        <DashboardShell
          tenantName="Lava Rápido"
          tenantSlug="lava-rapido"
          userName="Marina"
          {...MANAGER_ROLE}
          leadFormEnabled
          lockedFeatures={[]}
          operational
          isPlatformOwner={false}
        >
          <ResourceListPage />
        </DashboardShell>
      </Providers>,
    );
    expect(await screen.findByText('Camila Duarte')).toBeInTheDocument();
    emit('dashboard-shell', container.innerHTML);
  });

  it('Q4 customer shell: CustomerShell (lives in features/customer, not shells/)', () => {
    const { container } = render(
      <Providers client={makeClient()}>
        <CustomerShell tenantName="Lava Rápido" tenantSlug="lava-rapido" userName="Ana">
          <p>Minha conta</p>
        </CustomerShell>
      </Providers>,
    );
    emit('customer-shell', container.innerHTML);
  });

  it('Q4 hotsite modules from fixtures: HeroModule + AboutModule (no data fetching)', () => {
    const style = Object.entries(applyBranding(DEFAULT_HOTSITE_BRANDING))
      .map(([k, v]) => `${k}:${v}`)
      .join(';');
    const { container } = render(
      <Providers client={makeClient()}>
        <HeroModule
          slug="lava-rapido"
          tenantBrand={{ name: 'Lava Rápido' }}
          data={
            {
              headline: 'Seu carro brilhando',
              subheadline: 'Agende online',
              ctaLabel: 'Agendar',
              ctaLink: '/lava-rapido/booking',
            } as never
          }
        />
        <AboutModule
          slug="lava-rapido"
          data={{
            title: 'Sobre nós',
            body: 'Somos uma empresa **familiar**.',
            imagePosition: 'right',
          }}
        />
      </Providers>,
    );
    emit('hotsite-modules', container.innerHTML, style);
  });
});
