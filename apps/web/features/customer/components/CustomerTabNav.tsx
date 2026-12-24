'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { CustomerFeatureKey } from '@ikaro/types';
import { cn } from '@/shared/utils/cn';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import { getCustomerNavItems, getNavIconClass, isCustomerNavActive } from './customer-nav-items';

interface CustomerTabNavProps {
  readonly tenantSlug: string;
  /** `null` when unknown: every tab is shown. */
  readonly entitledFeatures?: readonly CustomerFeatureKey[] | null;
}

export function CustomerTabNav({
  tenantSlug,
  entitledFeatures = null,
}: CustomerTabNavProps): React.JSX.Element {
  const t = useTranslations('customer');
  const pathname = usePathname();
  const navItems = getCustomerNavItems(tenantSlug, entitledFeatures);
  const homeHref = navItems[0].href;

  const linkClass = (active: boolean) =>
    cn(
      'group flex items-center gap-1.5 border-b-2 px-4 py-3 text-sm font-medium transition-colors',
      active ? 'border-blue-600' : 'border-transparent',
    );
  const labelClass = (active: boolean) =>
    cn(active ? 'text-blue-600' : 'text-gray-900/40 group-hover:text-gray-900/70');

  return (
    <nav
      className="sticky top-[3.375rem] z-[5] hidden border-b border-gray-100 bg-white px-6 lg:flex"
      aria-label="customer-tabs"
    >
      {navItems.map((item) => {
        const { href, labelKey, Icon, iconColorClass } = item;
        const active = isCustomerNavActive(pathname, item, homeHref);
        return (
          <ShellNavLink
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={linkClass(active)}
          >
            <Icon
              className={getNavIconClass('h-4 w-4', iconColorClass, active)}
              aria-hidden="true"
            />
            <span className={labelClass(active)}>{t(labelKey)}</span>
          </ShellNavLink>
        );
      })}
    </nav>
  );
}
