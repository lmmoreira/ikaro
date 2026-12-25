'use client';

import { PageHeader } from '@/shared/components/ui/page-header';
import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type {
  CustomerLoyaltyBalanceResponse,
  CustomerLoyaltyEntriesResponse,
  CustomerLoyaltyRedemptionsResponse,
} from '@ikaro/types';
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { useCustomerCapabilities } from '../customer-tenant-access-context';
import { LoyaltyEntriesPanel } from './LoyaltyEntriesPanel';
import { LoyaltyRedemptionsPanel } from './LoyaltyRedemptionsPanel';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';

interface LoyaltyPageProps {
  readonly balance: CustomerLoyaltyBalanceResponse;
  readonly entries: CustomerLoyaltyEntriesResponse;
  readonly redemptions: CustomerLoyaltyRedemptionsResponse;
  readonly tenantSlug: string;
}

type LoyaltyTab = 'entries' | 'redemptions';

// While the tenant is suspended (UC-121) the page stays readable under a neutral notice and offers no
// booking link: what it offers is the tenant's capabilities. A booking link is safe here for a tenant
// that holds LOYALTY, because LOYALTY requires BOOKING.
export function LoyaltyPage({
  balance,
  entries,
  redemptions,
  tenantSlug,
}: LoyaltyPageProps): React.JSX.Element {
  const t = useTranslations('customer.loyalty');
  const tInactive = useTranslations('customer.inactiveTenant');
  const { showInactiveNotice, canStartBooking } = useCustomerCapabilities();
  const { formatDate, formatMoney } = useFormatting();
  const [activeTab, setActiveTab] = useState<LoyaltyTab>('entries');

  const isEmpty = balance.currentPoints === 0 && entries.total === 0;
  const conversionTotal =
    balance.conversionRate > 0 ? balance.currentPoints / balance.conversionRate : 0;

  return (
    <div className="w-full">
      <PageHeader title={t('title')} />

      {showInactiveNotice && (
        <Card
          data-testid="loyalty-inactive-notice"
          className="mt-4 flex flex-col gap-1 rounded-xl border-gray-200 bg-surface-panel p-4 shadow-none"
        >
          <p className="text-sm font-semibold text-gray-800">{tInactive('badge')}</p>
          <p className="text-sm leading-relaxed text-gray-600">{tInactive('loyaltyReadOnly')}</p>
        </Card>
      )}

      <div
        className={`mt-4 flex items-center gap-4 rounded-xl p-4 ${
          isEmpty
            ? 'bg-gray-300 text-gray-900'
            : 'bg-gradient-to-br from-blue-600 to-blue-700 text-white'
        }`}
      >
        <p data-testid="loyalty-balance-points" className="text-3xl font-extrabold leading-none">
          {balance.currentPoints}
        </p>

        <div className="min-w-0 flex-1 border-l border-white/20 pl-4">
          <p className="text-xs font-medium">{t('pointsActiveLabel')}</p>

          {!isEmpty && balance.nextExpiryDate !== null && balance.nextExpiryPoints !== null && (
            <p className={`mt-1 text-xs ${isEmpty ? 'text-gray-800' : 'text-blue-100'}`}>
              {t('expiryWarning', {
                points: balance.nextExpiryPoints,
                date: formatDate(new Date(balance.nextExpiryDate)),
              })}
            </p>
          )}

          {!isEmpty && balance.conversionRate > 0 && (
            <p className={`mt-1 text-xs ${isEmpty ? 'text-gray-800' : 'text-blue-100'}`}>
              {t('conversionRow', {
                rate: balance.conversionRate,
                unit: formatMoney(1),
                total: formatMoney(conversionTotal),
              })}
            </p>
          )}
        </div>
      </div>

      {isEmpty ? (
        <div
          data-testid="loyalty-empty-state"
          className="mt-6 flex flex-col items-center rounded-2xl border border-gray-100 bg-white px-6 py-12 text-center"
        >
          <p className="text-base font-semibold text-gray-900">{t('emptyTitle')}</p>
          <p className="mt-1 max-w-sm text-sm text-gray-500">{t('emptyBody')}</p>
          {canStartBooking && (
            <Button asChild className="mt-5">
              <Link href={`/${tenantSlug}/booking`}>{t('emptyCta')}</Link>
            </Button>
          )}
        </div>
      ) : (
        <>
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as LoyaltyTab)}>
            <TabsList className="mt-5 border-gray-100">
              {(['entries', 'redemptions'] as const).map((tab) => (
                <TabsTrigger
                  key={tab}
                  value={tab}
                  // The panels are separate components that own their `role="tabpanel"` and ids,
                  // and only the active one is mounted, so only its tab may point at it.
                  id={`loyalty-tab-${tab}`}
                  aria-controls={activeTab === tab ? `loyalty-panel-${tab}` : undefined}
                  className="flex-1 px-0 pb-3 pt-0 text-gray-900/40 hover:text-gray-900/40"
                >
                  {t(tab === 'entries' ? 'tabEntries' : 'tabRedemptions')}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {activeTab === 'entries' ? (
            <LoyaltyEntriesPanel entries={entries} tenantSlug={tenantSlug} />
          ) : (
            <LoyaltyRedemptionsPanel redemptions={redemptions} tenantSlug={tenantSlug} />
          )}
        </>
      )}
    </div>
  );
}
