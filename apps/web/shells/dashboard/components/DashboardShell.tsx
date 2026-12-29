'use client';

import { useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { FeatureKey } from '@ikaro/types';
import { SubscriptionBanner } from '@/features/billing/components/SubscriptionBanner';
import { isBillingSectionRoute } from '@/shells/dashboard/model/billing-route';
import { resolveDashboardNav } from '@/shells/dashboard/model/dashboard-nav';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { BottomNav } from './BottomNav';
import { MoreSheet } from './MoreSheet';
import { MAIN_CONTENT_ID, SkipLink } from '@/shared/components/SkipLink';

interface DashboardShellProps {
  readonly children: React.ReactNode;
  readonly tenantName: string;
  readonly tenantSlug: string;
  readonly userName: string | null;
  readonly role: 'STAFF' | 'MANAGER';
  readonly leadFormEnabled: boolean;
  readonly lockedFeatures: readonly FeatureKey[];
  // False while the tenant is suspended (the nav disables every entry but the subscription page).
  // Required, with no default: a layout that forgets it would silently render the wrong shell.
  readonly operational: boolean;
  // Whether the manager belongs to the platform owner ("Somente Ikaro"). Required for the same reason:
  // a layout that forgot it hid the section on every route it served.
  readonly isPlatformOwner: boolean;
  readonly topbarAction?: React.ReactNode;
}

export function DashboardShell({
  children,
  tenantName,
  tenantSlug,
  userName,
  role,
  leadFormEnabled,
  lockedFeatures,
  operational,
  isPlatformOwner,
  topbarAction,
}: DashboardShellProps): React.JSX.Element {
  const [sheetOpen, setSheetOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  // The summary route is manager-only, so staff never mount the banner (and never ask). The billing
  // section carries the same alerts itself.
  const showBanner = role === 'MANAGER' && !isBillingSectionRoute(pathname);
  // The navigation is resolved once for the three views of it (sidebar, bottom bar, sheet), so they
  // can never disagree about an item: which are shown, locked or hidden (Leads has all three states)
  // and whether the "Mais" sheet exists.
  const nav = resolveDashboardNav({
    role,
    lockedFeatures,
    toggles: { leadForm: leadFormEnabled },
    operational,
    isPlatformOwner,
  });

  return (
    <div className="flex min-h-screen" data-slot="dashboard-shell">
      <SkipLink />
      <Sidebar
        tenantName={tenantName}
        tenantSlug={tenantSlug}
        userName={userName}
        role={role}
        nav={nav}
        lockedFeatures={lockedFeatures}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar tenantName={tenantName} userName={userName} action={topbarAction} />
        {/* Focusable by script only: hiding the banner hands focus here so a keyboard user keeps their place. */}
        <main
          ref={mainRef}
          id={MAIN_CONTENT_ID}
          tabIndex={-1}
          className="flex-1 bg-surface-app p-4 pb-24 focus:outline-none lg:p-6 lg:pb-6"
        >
          {showBanner && <SubscriptionBanner returnFocusRef={mainRef} />}
          {children}
        </main>
        <BottomNav
          nav={nav}
          lockedFeatures={lockedFeatures}
          onOpenSheet={() => setSheetOpen(true)}
        />
      </div>

      {nav.hasSheet && (
        <MoreSheet
          role={role}
          nav={nav}
          lockedFeatures={lockedFeatures}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          tenantSlug={tenantSlug}
        />
      )}
    </div>
  );
}
