'use client';

import { useTranslations } from 'next-intl';
import type { FeatureKey } from '@ikaro/types';
import { LogOut } from 'lucide-react';
import { getPublicEnv } from '@/shared/lib/runtime-env/public-env';
import { isRouteLocked } from '@/shared/lib/billing/feature-registry';
import { cn } from '@/shared/utils/cn';
import type { DashboardNav } from '@/shells/dashboard/model/dashboard-nav';
import { NavLockMark } from './NavLockMark';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import { SchedulingExceptionsSheetItem } from './SchedulingExceptionsNavItem';
import { Dialog, DialogContent, DialogTitle } from '@/shared/components/ui/dialog';

interface MoreSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly tenantSlug: string;
  readonly role: 'STAFF' | 'MANAGER';
  // What the dashboard shell resolved for this caller (`resolveDashboardNav`): the header-less items
  // and the manager section, each shown or locked (UC-125).
  readonly nav: DashboardNav;
  // The features the tenant does not hold: the scheduling-exceptions item, which the shell composes
  // itself, renders locked.
  readonly lockedFeatures: readonly FeatureKey[];
}

// A disabled item keeps the row but loses the press feedback and dims, like the sidebar's.
function sheetItemClass(disabled: boolean): string {
  return cn(
    'flex items-center gap-[0.875rem] px-5 py-[0.875rem] text-[0.9375rem] font-medium text-gray-900 transition-colors',
    disabled ? 'cursor-not-allowed opacity-40' : 'active:bg-blue-50',
  );
}

// Renamed from ManagerSheet (M20-S10) — this sheet also serves STAFF once a toggled module such as
// the lead form is shown (BottomNav's "Mais" trigger opens it for STAFF too in that case), so its
// content is no longer manager-exclusive. The header-less items (Leads) render for either role; the
// "Somente Gerente" section below them stays MANAGER-only, unchanged.
export function MoreSheet({
  open,
  onClose,
  tenantSlug,
  role,
  nav,
  lockedFeatures,
}: MoreSheetProps): React.JSX.Element {
  const t = useTranslations('dashboard');
  const logoutUrl = `${getPublicEnv('NEXT_PUBLIC_BFF_URL')}/auth/logout?tenantSlug=${tenantSlug}`;

  // The shared `ui/dialog` as a bottom sheet (the recipe of `BookingActionSheetShell`): Radix gives it
  // Escape, a focus trap, focus given back to "Mais" and an inert page behind it, and unmounts it
  // while closed. Mobile it is anchored to the bottom edge and slides up; from `lg` (where the bar
  // that opens it is hidden) it is a centred card.
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        motion="sheet"
        overlayClassName="bg-black/35"
        overlayTestId="more-sheet-overlay"
        data-testid="more-sheet-panel"
        aria-describedby={undefined}
        className="inset-x-0 bottom-0 top-auto block max-h-[85dvh] w-full max-w-none overflow-y-auto pb-[env(safe-area-inset-bottom)] translate-x-0 translate-y-0 gap-0 rounded-b-none rounded-t-2xl border-0 bg-white p-0 shadow-none lg:inset-auto lg:left-1/2 lg:top-1/2 lg:max-w-[28rem] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-lg lg:[--sheet-offset:1rem]"
      >
        <DialogTitle className="sr-only">{t('nav.moreSheetTitle')}</DialogTitle>

        {/* Drag handle — mobile only */}
        <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-gray-900/15 lg:hidden" />

        {/* Header-less items (Leads) — visible to either role once the module is enabled */}
        {nav.sheetMain.map(({ href, labelKey, Icon, locked, disabled }, index) => (
          <ShellNavLink
            key={href}
            href={href}
            disabled={disabled}
            onClick={onClose}
            data-locked={locked ? 'true' : undefined}
            className={cn(sheetItemClass(disabled), index === 0 && 'mt-2')}
          >
            <Icon className="h-5 w-5 shrink-0 opacity-60" />
            {t(labelKey)}
            {locked ? <NavLockMark className="ml-auto" /> : null}
          </ShellNavLink>
        ))}

        {role === 'MANAGER' && (
          <>
            {/* Section label */}
            <p className="px-5 pb-1 pt-3 text-[0.6875rem] font-bold uppercase tracking-[0.07em] text-gray-600">
              {t('nav.managerOnly')}
            </p>

            {/* Nav items */}
            <SchedulingExceptionsSheetItem
              onClose={onClose}
              locked={isRouteLocked('/dashboard/scheduling-exceptions', lockedFeatures)}
              disabled={!nav.operational}
            />
            {nav.sheetManager.map(({ href, labelKey, Icon, locked, disabled }) => {
              return (
                <ShellNavLink
                  key={href}
                  href={href}
                  disabled={disabled}
                  onClick={onClose}
                  data-locked={locked ? 'true' : undefined}
                  className={sheetItemClass(disabled)}
                >
                  <Icon className="h-5 w-5 shrink-0 opacity-60" />
                  {t(labelKey)}
                  {locked ? <NavLockMark className="ml-auto" /> : null}
                </ShellNavLink>
              );
            })}
          </>
        )}

        {nav.sheetPlatform.length > 0 && (
          <>
            <p className="px-5 pb-1 pt-3 text-[0.6875rem] font-bold uppercase tracking-[0.07em] text-gray-600">
              {t('nav.platformOnly')}
            </p>
            {nav.sheetPlatform.map(({ href, labelKey, Icon, disabled }) => (
              <ShellNavLink
                key={href}
                href={href}
                disabled={disabled}
                onClick={onClose}
                className={sheetItemClass(disabled)}
              >
                <Icon className="h-5 w-5 shrink-0 opacity-60" />
                {t(labelKey)}
              </ShellNavLink>
            ))}
          </>
        )}

        {/* Sair */}
        <div className="mt-1 border-t border-gray-100 px-5 py-3">
          <a
            href={logoutUrl}
            className="flex items-center gap-[0.875rem] py-2 text-[0.9375rem] font-medium text-red-600"
          >
            <LogOut className="h-5 w-5" />
            {t('sidebar.signOut')}
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
