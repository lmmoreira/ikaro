'use client';

import type { BookingLineResourceEntry } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/shared/components/ui/badge';
import { useRequirementRowLabel } from '../../hooks/useRequirementRowLabel';
import { BookingDetailRow, BookingDetailSection } from './BookingDetailSection';

interface BookingResourcesCardProps {
  readonly resources: readonly BookingLineResourceEntry[];
}

// One row per resource of the booking, labelled "<type> · <label>" (the type alone when the
// requirement has no label, so two same-type resources stay apart): the name and who picked it, or
// for a fungible pool just the reserved quantity (the pool never says which unit). Present for
// every status, a cancelled booking included, because it reads the durable assignment record.
export function BookingResourcesCard({
  resources,
}: BookingResourcesCardProps): React.JSX.Element | null {
  const t = useTranslations('booking.detailCards');
  const rowLabel = useRequirementRowLabel();
  if (resources.length === 0) return null;

  return (
    <BookingDetailSection
      title={t('resourcesTitle')}
      testId="booking-resources-card"
      note={t('resourcesNote')}
    >
      {resources.map((entry, index) => (
        <BookingDetailRow
          key={`${entry.lineId}-${entry.requirementId ?? 'none'}-${index}`}
          label={rowLabel(entry.resourceType, entry.requirementLabel)}
          hint={
            entry.resourceName === null && entry.quantity !== null
              ? t('poolQuantity', { count: entry.quantity })
              : undefined
          }
        >
          {entry.resourceName ?? t('poolLabel')}
          {entry.origin !== null && (
            <Badge variant="neutral" size="sm" className="ml-2">
              {entry.origin === 'CUSTOMER_CHOICE' ? t('originChosen') : t('originAssigned')}
            </Badge>
          )}
        </BookingDetailRow>
      ))}
    </BookingDetailSection>
  );
}
