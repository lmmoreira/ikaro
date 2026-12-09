'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';

type ShellNavLinkProps = Omit<React.ComponentProps<typeof Link>, 'href' | 'onNavigate'> & {
  readonly href: string;
  // An item that cannot be followed right now (a suspended account keeps only the subscription
  // page): drawn as a disabled link, with no `href`, no handler and no navigation guard.
  readonly disabled?: boolean;
};

// Only the `data-*` attributes of a disabled item survive (the E2E specs click by test id): every
// other prop of a link is a navigation prop that a non-link element must not carry.
function dataAttributes(props: object): Record<string, string> {
  return Object.fromEntries(
    Object.entries(props).filter(([name]) => name.startsWith('data-')),
  ) as Record<string, string>;
}

// A shell navigation item (the dashboard's Sidebar, BottomNav and MoreSheet, the customer account's
// tab nav, "+ Novo" and avatar menus). Before a client navigation it asks
// the page being shown whether it holds unsaved edits and cancels the navigation when it does. A
// modified click (new tab) and an external URL never reach `onNavigate`, so they are not asked.
// A click on the page's own path leaves nothing behind (Billing keeps every tab's draft mounted),
// so it is not asked either.
export function ShellNavLink({
  href,
  disabled = false,
  ...props
}: ShellNavLinkProps): React.JSX.Element {
  const registry = useNavigationGuardRegistry();
  const pathname = usePathname();
  if (disabled) {
    // `role="link"` keeps the item announced as a link, and `aria-disabled` says it is not available.
    return (
      <span role="link" aria-disabled="true" className={props.className} {...dataAttributes(props)}>
        {props.children}
      </span>
    );
  }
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
