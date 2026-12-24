'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import { useOpenSchedulingExceptionsCount } from '@/features/booking/hooks/useSchedulingExceptions';
import { cn } from '@/shared/utils/cn';
import { NavLockMark } from './NavLockMark';
import { ShellNavLink } from '@/shared/components/ShellNavLink';

const HREF = '/dashboard/scheduling-exceptions';

// Both items below render for the MANAGER role only, so a STAFF user never mounts the count
// query. The open count shows only above zero.
function useBadge(): number {
  const { data } = useOpenSchedulingExceptionsCount();
  return data ?? 0;
}

// Sidebar entry: right below "Agenda", with the open-entries badge. While BOOKING is locked, or the
// tenant is suspended, the count read would only be denied, so such an entry mounts no query: a
// locked one is a padlocked link and a disabled one is not a link at all.
export function SchedulingExceptionsSidebarItem({
  locked = false,
  disabled = false,
}: {
  readonly locked?: boolean;
  readonly disabled?: boolean;
}): React.JSX.Element {
  return locked || disabled ? (
    <SidebarLink locked={locked} disabled={disabled} count={0} />
  ) : (
    <LiveSidebarItem />
  );
}

function LiveSidebarItem(): React.JSX.Element {
  const count = useBadge();
  return <SidebarLink locked={false} disabled={false} count={count} />;
}

function SidebarLink({
  locked,
  disabled,
  count,
}: {
  readonly locked: boolean;
  readonly disabled: boolean;
  readonly count: number;
}): React.JSX.Element {
  const t = useTranslations('dashboard');
  const pathname = usePathname();
  const active = pathname.startsWith(HREF) && !disabled;
  const padlocked = locked && !disabled;

  return (
    <ShellNavLink
      href={HREF}
      disabled={disabled}
      data-testid="sidebar-nav-scheduling-exceptions"
      data-locked={padlocked ? 'true' : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
        disabled && 'cursor-not-allowed text-white/60 opacity-40',
        !disabled &&
          (active
            ? 'bg-blue-600 text-white'
            : 'text-white/60 hover:bg-white/[0.07] hover:text-white/90'),
      )}
    >
      <AlertTriangle className={cn('h-4 w-4 shrink-0', padlocked && 'opacity-60')} />
      {t('nav.schedulingExceptions')}
      {padlocked ? <NavLockMark className="ml-auto" /> : null}
      {count > 0 ? (
        <span
          data-testid="scheduling-exceptions-badge"
          className={cn(
            'ml-auto rounded-full px-1.5 text-[0.6875rem] font-bold',
            active ? 'bg-white text-blue-600' : 'bg-red-600 text-white',
          )}
        >
          {count}
        </span>
      ) : null}
    </ShellNavLink>
  );
}

// "Mais" sheet entry (mobile): the bottom nav is full, so the item lives here, first in the
// manager section.
export function SchedulingExceptionsSheetItem({
  onClose,
  locked = false,
  disabled = false,
}: {
  readonly onClose: () => void;
  readonly locked?: boolean;
  readonly disabled?: boolean;
}): React.JSX.Element {
  return locked || disabled ? (
    <SheetLink onClose={onClose} locked={locked} disabled={disabled} count={0} />
  ) : (
    <LiveSheetItem onClose={onClose} />
  );
}

function LiveSheetItem({ onClose }: { readonly onClose: () => void }): React.JSX.Element {
  const count = useBadge();
  return <SheetLink onClose={onClose} locked={false} disabled={false} count={count} />;
}

function SheetLink({
  onClose,
  locked,
  disabled,
  count,
}: {
  readonly onClose: () => void;
  readonly locked: boolean;
  readonly disabled: boolean;
  readonly count: number;
}): React.JSX.Element {
  const t = useTranslations('dashboard');
  const padlocked = locked && !disabled;

  return (
    <ShellNavLink
      href={HREF}
      disabled={disabled}
      onClick={onClose}
      data-testid="more-sheet-scheduling-exceptions"
      data-locked={padlocked ? 'true' : undefined}
      className={cn(
        'flex items-center gap-[0.875rem] px-5 py-[0.875rem] text-[0.9375rem] font-medium text-gray-900 transition-colors',
        disabled ? 'cursor-not-allowed opacity-40' : 'active:bg-blue-50',
      )}
    >
      <AlertTriangle className="h-5 w-5 shrink-0 opacity-60" />
      {t('nav.schedulingExceptions')}
      {padlocked ? <NavLockMark className="ml-auto" /> : null}
      {count > 0 ? (
        <span
          data-testid="scheduling-exceptions-badge"
          className="ml-auto rounded-full bg-red-600 px-1.5 text-[0.6875rem] font-bold text-white"
        >
          {count}
        </span>
      ) : null}
    </ShellNavLink>
  );
}
