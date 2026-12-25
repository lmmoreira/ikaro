'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover';
import { cn } from '@/shared/utils/cn';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import { recurringScheduleNewPath } from '../recurring-schedule-model';
import { useCustomerCapabilities } from './customer-tenant-access-context';

interface NewReservationMenuProps {
  readonly tenantSlug: string;
  /** Stretches the trigger across its container (Início's mobile button). */
  readonly fullWidth?: boolean;
}

/**
 * The customer's one "create" action: "+ Novo ▾" with a one-off booking and a recurring
 * reservation. The desktop topbar renders it on every my-account screen; on mobile, where the topbar
 * has no room, the pages that offer a create action render the same menu in the page.
 *
 * Its state comes from the tenant's capabilities: every entry is owned by `BOOKING`, so a tenant
 * without it has nothing to create and the menu is absent (not disabled, which would read as a
 * temporary suspension); while the tenant is suspended (UC-121) neither a booking nor a recurring
 * reservation can be created, so it is a disabled button.
 */
export function NewReservationMenu({
  tenantSlug,
  fullWidth = false,
}: NewReservationMenuProps): React.JSX.Element | null {
  const t = useTranslations('customer.newMenu');
  const tInactive = useTranslations('customer.inactiveTenant');
  const [open, setOpen] = useState(false);
  const { newBookingMenu } = useCustomerCapabilities();

  if (newBookingMenu === 'absent') return null;

  if (newBookingMenu === 'disabled') {
    return (
      <Button
        type="button"
        size={fullWidth ? 'default' : 'sm'}
        disabled
        title={tInactive('newDisabledHint')}
        data-testid="new-booking-disabled"
        className={cn(fullWidth && 'w-full')}
      >
        + {t('label')}
      </Button>
    );
  }

  const items = [
    {
      testId: 'new-menu-booking',
      href: `/${tenantSlug}/booking`,
      title: t('booking'),
      hint: t('bookingHint'),
    },
    {
      testId: 'new-menu-recurring',
      href: recurringScheduleNewPath(tenantSlug),
      title: t('recurring'),
      hint: t('recurringHint'),
    },
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size={fullWidth ? 'default' : 'sm'}
          data-testid="new-menu-trigger"
          className={cn('gap-1.5', fullWidth && 'w-full')}
        >
          + {t('label')}
          <ChevronDown className="h-3 w-3" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        role="menu"
        className="w-[17rem] overflow-hidden rounded-xl p-0"
        data-testid="new-menu"
      >
        {items.map((item) => (
          <ShellNavLink
            key={item.testId}
            href={item.href}
            role="menuitem"
            data-testid={item.testId}
            onClick={() => setOpen(false)}
            className="block border-t border-gray-100 px-4 py-3 first:border-t-0 hover:bg-surface-panel"
          >
            <strong className="block text-sm text-gray-900">{item.title}</strong>
            <span className="mt-0.5 block text-xs leading-snug text-gray-500">{item.hint}</span>
          </ShellNavLink>
        ))}
      </PopoverContent>
    </Popover>
  );
}
