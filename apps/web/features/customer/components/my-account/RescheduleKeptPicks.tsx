'use client';

import { useTranslations } from 'next-intl';
import type { BookingRescheduleKeptPick } from '@ikaro/types';
import { Card } from '@/shared/components/ui/card';
import { useRequirementRowLabel } from '@/features/booking/hooks/useRequirementRowLabel';

interface RescheduleKeptPicksProps {
  readonly keptPicks: readonly BookingRescheduleKeptPick[];
  /** The booking holds several services: a pick then names its service. A leg pick always names its leg. */
  readonly showServiceName: boolean;
}

export function RescheduleKeptPicks({
  keptPicks,
  showServiceName,
}: RescheduleKeptPicksProps): React.JSX.Element | null {
  const t = useTranslations('customer.reschedule');
  const rowLabel = useRequirementRowLabel();

  if (keptPicks.length === 0) return null;

  return (
    <Card
      className="rounded-xl border-gray-100 p-4 shadow-none"
      data-testid="reschedule-kept-picks"
    >
      <p className="mb-2 text-sm font-semibold text-gray-900">{t('keptSectionLabel')}</p>
      <div>
        {keptPicks.map((pick, index) => {
          const title = rowLabel(pick.resourceType, pick.requirementLabel);
          const context = pick.legName ?? (showServiceName ? pick.serviceName : null);
          return (
            <div
              key={`${pick.requirementId ?? 'none'}-${pick.resourceName}-${index}`}
              className="flex justify-between gap-4 border-b border-gray-100 py-2 text-sm last:border-b-0"
            >
              <span className="text-gray-500">
                {context === null ? title : t('keptPickLabel', { name: context, type: title })}
              </span>
              <span className="text-right font-medium text-gray-900">{pick.resourceName}</span>
            </div>
          );
        })}
        <p className="pt-2 text-xs leading-relaxed text-gray-500">{t('keptNote')}</p>
      </div>
    </Card>
  );
}
