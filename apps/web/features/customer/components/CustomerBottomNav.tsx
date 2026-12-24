'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import type { CustomerFeatureKey } from '@ikaro/types';
import {
  getCustomerNavItems,
  getNavIconClass,
  isCustomerNavActive,
  shouldShowCustomerBottomNav,
} from './customer-nav-items';

interface CustomerBottomNavProps {
  readonly tenantSlug: string;
  /** `null` when unknown: every tab is shown. */
  readonly entitledFeatures?: readonly CustomerFeatureKey[] | null;
}

export function CustomerBottomNav({
  tenantSlug,
  entitledFeatures = null,
}: CustomerBottomNavProps): React.JSX.Element | null {
  const t = useTranslations('customer');
  const pathname = usePathname();
  const navItems = getCustomerNavItems(tenantSlug, entitledFeatures);
  const homeHref = navItems[0].href;

  if (!shouldShowCustomerBottomNav(pathname)) return null;

  const linkClass =
    'flex flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[0.625rem] font-semibold tracking-[0.02em] transition-opacity';
  const labelClass = (active: boolean) => (active ? 'text-blue-600' : 'text-gray-900/40');

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-gray-100 bg-white lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0)' }}
      aria-label="customer-bottom-nav"
    >
      {navItems.map((item) => {
        const { href, labelKey, Icon, iconColorClass } = item;
        const active = isCustomerNavActive(pathname, item, homeHref);
        return (
          <ShellNavLink
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={linkClass}
          >
            <Icon
              className={getNavIconClass('h-[1.375rem] w-[1.375rem]', iconColorClass, active)}
              aria-hidden="true"
            />
            <span className={labelClass(active)}>{t(labelKey)}</span>
          </ShellNavLink>
        );
      })}
    </nav>
  );
}
