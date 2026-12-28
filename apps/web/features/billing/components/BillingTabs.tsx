'use client';

import { useCallback, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs';
import { cn } from '@/shared/utils/cn';
import { ShellNavigationGuardDialog } from '@/shells/dashboard/components/ShellNavigationGuardDialog';
import { hasPaneContent, useBillingTabActions } from '../model/billing-tab-action';
import {
  BILLING_TABS,
  billingTabHref,
  parseBillingTab,
  type BillingTab,
} from '../model/billing-tabs';
import { AutoBillingComingSoon } from './AutoBillingComingSoon';
import { BillingActionPane } from './BillingActionPane';
import { BillingChargesTab } from './BillingChargesTab';
import { BillingIdentityTab } from './BillingIdentityTab';
import { BillingPlanTab } from './BillingPlanTab';
import { BillingSummaryTab } from './BillingSummaryTab';
import { BillingTabLabel } from './BillingTabLabel';
import { ExemptNotice } from './ExemptNotice';

interface BillingTabsProps {
  readonly summary: BillingSummaryReadyResponse;
  readonly talkToUsHref: string | null;
}

// One page, five tabs, one primary action per tab (UC-117). An exempt account (A7) has nothing to
// pay, plan or change: every tab shows the exempt notice and nothing else, no panel, no action pane. The tab is the `?tab=` value, so a link
// from the banner or a locked feature opens it directly; every panel stays mounted (a tab's unsaved
// draft survives a tab switch) and a tab fetches only once it has been opened.
export function BillingTabs({ summary, talkToUsHref }: BillingTabsProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.tabs');
  const tPage = useTranslations('dashboard.billing');
  const searchParams = useSearchParams();
  const tab = parseBillingTab(searchParams.get('tab'));
  const { actions, changeHandlers, dirtyTabs } = useBillingTabActions();
  // The mobile action bar is fixed: the page keeps room for it only when the tab has a pane.
  const hasPane = hasPaneContent(actions[tab]);
  const [visited, setVisited] = useState<ReadonlySet<BillingTab>>(() => new Set([tab]));

  // A tab that has been opened stays "visited" (its query stays enabled). Derived while rendering,
  // the way React documents adjusting state to a changed value, not from an effect.
  if (!visited.has(tab)) setVisited(new Set(visited).add(tab));

  // The native History API, which Next integrates with `useSearchParams`: the URL and the tab change
  // on the client only. `router.replace` would re-render the dynamic page on the server for every
  // click, reading the summary from the BFF again for a tab that needs nothing from it.
  const selectTab = useCallback((next: BillingTab) => {
    window.history.replaceState(null, '', billingTabHref(next));
  }, []);

  return (
    <Tabs value={tab} onValueChange={(value) => selectTab(parseBillingTab(value))}>
      <div className={cn('space-y-4 lg:space-y-6', hasPane && 'pb-28 lg:pb-0')}>
        {/* One guard for the page: every panel stays mounted, so Dados and Plano can both hold a
            draft and each registering on its own would let one overwrite the other's interceptor. */}
        <ShellNavigationGuardDialog
          isDirty={dirtyTabs.size > 0}
          description={tPage('unsavedChangesDescription')}
        />
        <TabsList
          aria-label={t('ariaLabel')}
          className="overflow-x-auto"
          data-testid="billing-tabs"
        >
          {BILLING_TABS.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              data-testid="billing-tab-trigger"
              data-tab={value}
            >
              <BillingTabLabel tab={value} dirty={dirtyTabs.has(value)} />
            </TabsTrigger>
          ))}
        </TabsList>

        {summary.exempt ? (
          <ExemptNotice />
        ) : (
          <div
            className={cn(
              'grid grid-cols-1 gap-6',
              hasPane && 'lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start',
            )}
          >
            <div>
              <TabsContent value="summary" forceMount hidden={tab !== 'summary'}>
                <BillingSummaryTab
                  summary={summary}
                  onSelectTab={selectTab}
                  onActionChange={changeHandlers.summary}
                  talkToUsHref={talkToUsHref}
                />
              </TabsContent>
              <TabsContent value="plan" forceMount hidden={tab !== 'plan'}>
                <BillingPlanTab
                  summary={summary}
                  enabled={visited.has('plan')}
                  onActionChange={changeHandlers.plan}
                  onSelectTab={selectTab}
                />
              </TabsContent>
              <TabsContent value="charges" forceMount hidden={tab !== 'charges'}>
                <BillingChargesTab
                  summary={summary}
                  enabled={visited.has('charges')}
                  onActionChange={changeHandlers.charges}
                />
              </TabsContent>
              <TabsContent value="details" forceMount hidden={tab !== 'details'}>
                <BillingIdentityTab
                  summary={summary}
                  enabled={visited.has('details')}
                  onActionChange={changeHandlers.details}
                />
              </TabsContent>
              <TabsContent value="automatic" forceMount hidden={tab !== 'automatic'}>
                <AutoBillingComingSoon />
              </TabsContent>
            </div>
            <BillingActionPane action={actions[tab] ?? null} />
          </div>
        )}
      </div>
    </Tabs>
  );
}
