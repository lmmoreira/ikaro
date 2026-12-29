'use client';

import type { CustomerFeatureKey } from '@ikaro/types';
import { CustomerTenantAccessProvider } from './customer-tenant-access-context';
import { CustomerTopbar } from './CustomerTopbar';
import { CustomerTabNav } from './CustomerTabNav';
import { CustomerBottomNav } from './CustomerBottomNav';
import { MAIN_CONTENT_ID, SkipLink } from '@/shared/components/SkipLink';

interface CustomerShellProps {
  readonly children: React.ReactNode;
  readonly tenantName: string;
  readonly tenantSlug: string;
  readonly userName: string | null;
  /** `false` while the tenant is suspended (UC-121); provided to every component below. */
  readonly tenantOperational?: boolean;
  /** The customer-facing features the tenant holds; `null` when unknown (every tab is shown). */
  readonly entitledFeatures?: readonly CustomerFeatureKey[] | null;
}

export function CustomerShell({
  children,
  tenantName,
  tenantSlug,
  userName,
  tenantOperational = true,
  entitledFeatures = null,
}: CustomerShellProps): React.JSX.Element {
  return (
    <CustomerTenantAccessProvider
      operational={tenantOperational}
      entitledFeatures={entitledFeatures}
    >
      <div className="flex min-h-screen flex-col">
        <SkipLink />
        <CustomerTopbar tenantName={tenantName} tenantSlug={tenantSlug} userName={userName} />
        <CustomerTabNav tenantSlug={tenantSlug} entitledFeatures={entitledFeatures} />
        <main
          id={MAIN_CONTENT_ID}
          tabIndex={-1}
          className="flex-1 bg-surface-app p-4 pb-24 focus:outline-none lg:p-6 lg:pb-6"
        >
          {children}
        </main>
        <CustomerBottomNav tenantSlug={tenantSlug} entitledFeatures={entitledFeatures} />
      </div>
    </CustomerTenantAccessProvider>
  );
}
