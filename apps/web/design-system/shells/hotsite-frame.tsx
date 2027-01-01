import type { HotsiteBusinessInfoResponse, HotsiteNavigationItem } from '@ikaro/types';
import { Footer } from '@/shells/hotsite/components/Footer';
import { HotsiteAuthBar } from '@/shells/hotsite/components/HotsiteAuthBar';
import { FIXTURE_TENANT_NAME, FIXTURE_TENANT_SLUG } from './harness';

// The hotsite page frame as the tenant layout draws it, from typed fixtures: the tenant root, the
// header, the page content, the footer. The shell generator (`render-shells.tsx`) and the catalog's
// hotsite shell story both render this one composition. It imports no test runner: it is plain
// components, so Storybook can load it.

// `app/[slug]/layout.tsx` wraps every tenant page, the hotsite and the customer account alike, in
// this root: the tenant's body font on a wrapper that also carries the `--ba-*` values (the static
// stylesheet has the defaults on `:root`). That layout is a server component the generator cannot
// render, so the wrapper is written here and `shells.spec.tsx` checks the layout still has it.
export const HOTSITE_ROOT_ID = 'hotsite-root';
export const HOTSITE_ROOT_FONT = 'var(--ba-body-font)';

export function HotsiteRoot({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div id={HOTSITE_ROOT_ID} style={{ fontFamily: HOTSITE_ROOT_FONT }}>
      {children}
    </div>
  );
}

// The tenant a hotsite frame is drawn for. `default` is the shell fixtures' car wash; `studio` is the
// class studio of the journeys about classes, so their header and footer match their content.
export interface HotsiteTenant {
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly navigation: HotsiteNavigationItem[];
  readonly business: HotsiteBusinessInfoResponse;
}

export const HOTSITE_TENANT_KEYS = ['default', 'studio'] as const;
export type HotsiteTenantKey = (typeof HOTSITE_TENANT_KEYS)[number];

export const HOTSITE_TENANTS: Record<HotsiteTenantKey, HotsiteTenant> = {
  default: {
    slug: FIXTURE_TENANT_SLUG,
    name: FIXTURE_TENANT_NAME,
    tagline: 'Seu carro brilhando',
    navigation: [
      { label: 'Início', target: 'home' },
      { label: 'Serviços', target: 'service-list' },
      { label: 'Sobre', target: 'about' },
    ],
    business: {
      phone: '+5511999990000',
      email: 'oi@lavarapido.example',
      address: null,
      socialLinks: null,
    },
  },
  studio: {
    slug: 'vitta-studio',
    name: 'Vitta Studio',
    tagline: 'Movimento com cuidado e atenção',
    navigation: [
      { label: 'Início', target: 'home' },
      { label: 'Turmas', target: 'service-list' },
      { label: 'Sobre', target: 'about' },
    ],
    business: {
      phone: '+5511988887777',
      email: 'oi@vittastudio.example',
      address: null,
      socialLinks: null,
    },
  },
};

export function HotsiteFrame({
  children,
  tenant = HOTSITE_TENANTS.default,
  slug = tenant.slug,
}: {
  readonly children: React.ReactNode;
  readonly tenant?: HotsiteTenant;
  // The tenant slug the header asks the session of: the catalog answers per slug.
  readonly slug?: string;
}): React.JSX.Element {
  return (
    <HotsiteRoot>
      <HotsiteAuthBar
        slug={slug}
        logoUrl=""
        tenantName={tenant.name}
        navigation={tenant.navigation}
      />
      {children}
      <Footer
        slug={slug}
        tenantName={tenant.name}
        logoUrl=""
        data={{ tagline: tenant.tagline, showWhatsapp: false }}
        business={tenant.business}
      />
    </HotsiteRoot>
  );
}
