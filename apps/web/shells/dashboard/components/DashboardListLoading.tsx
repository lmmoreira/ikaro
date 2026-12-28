'use client';

import { useTranslations } from 'next-intl';
import { ListCard, ListCardSkeleton } from '@/shared/components/ui/list-card';

// What a dashboard list whose rows the server fetches shows while its route loads: the shared card
// with the shared skeleton, so the list looks the same loading as it does loaded. Each list route
// renders it from the `loading.tsx` beside its page, inside a `(list)` route group so the boundary
// covers the list and not the create, edit or detail routes under the same section.
export function DashboardListLoading(): React.JSX.Element {
  const t = useTranslations('common');
  return (
    <div className="space-y-4">
      <ListCard>
        <ListCardSkeleton label={t('loading')} data-testid="dashboard-list-loading" />
      </ListCard>
    </div>
  );
}
