'use client';

import { useTranslations } from 'next-intl';

// The loading state of the whole page (UC-117 A1, prototype `01f`): the tab bar is drawn at once and
// each panel is blocks. `ui/` has no skeleton primitive, so these are inline `animate-pulse` blocks.
// Not a live region: `aria-busy` marks the area while the visually hidden text says what is loading. It reads the
// layout's locale provider, so the route's `loading.tsx` renders it with the tenant's language.
export function BillingSkeleton(): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  return (
    <div className="space-y-4" aria-busy="true" data-testid="billing-skeleton">
      <p className="sr-only">{t('loading')}</p>
      <div className="flex gap-2 border-b border-gray-200 pb-2">
        {[0, 1, 2, 3, 4].map((tab) => (
          <div key={tab} className="h-8 w-24 animate-pulse rounded-md bg-gray-100" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          {[0, 1, 2].map((card) => (
            <div key={card} className="h-32 animate-pulse rounded-lg bg-gray-100" />
          ))}
        </div>
        <div className="hidden h-40 animate-pulse rounded-lg bg-gray-100 lg:block" />
      </div>
    </div>
  );
}
