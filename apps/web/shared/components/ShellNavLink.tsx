'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';

type ShellNavLinkProps = Omit<React.ComponentProps<typeof Link>, 'href' | 'onNavigate'> & {
  readonly href: string;
};

// A shell navigation item (the dashboard's Sidebar, BottomNav and MoreSheet, the customer account's
// tab nav, "+ Novo" and avatar menus). Before a client navigation it asks
// the page being shown whether it holds unsaved edits and cancels the navigation when it does. A
// modified click (new tab) and an external URL never reach `onNavigate`, so they are not asked.
// A click on the page's own path leaves nothing behind (Billing keeps every tab's draft mounted),
// so it is not asked either.
export function ShellNavLink({ href, ...props }: ShellNavLinkProps): React.JSX.Element {
  const registry = useNavigationGuardRegistry();
  const pathname = usePathname();
  return (
    <Link
      {...props}
      href={href}
      onNavigate={(event) => {
        if (href === pathname) return;
        if (registry?.intercept(href)) event.preventDefault();
      }}
    />
  );
}
