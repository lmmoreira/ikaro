'use client';

import type { RecurringScheduleStatus } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import type { BadgeTone } from '@/shared/components/ui/badge';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';

interface RecurringTopbarBadgeProps {
  readonly status: RecurringScheduleStatus;
}

// Each schedule status's label key and tone, looked up rather than branched on.
const RECURRING_TOPBAR_BADGE: Record<
  RecurringScheduleStatus,
  {
    readonly labelKey: 'statusPending' | 'statusACTIVE' | 'statusENDED' | 'statusCANCELLED';
    readonly tone: BadgeTone;
  }
> = {
  PENDING_APPROVAL: { labelKey: 'statusPending', tone: 'yellow' },
  ACTIVE: { labelKey: 'statusACTIVE', tone: 'success' },
  ENDED: { labelKey: 'statusENDED', tone: 'slate' },
  CANCELLED: { labelKey: 'statusCANCELLED', tone: 'neutral' },
};

// The recurring schedule's status in the dashboard topbar.
export function RecurringTopbarBadge({ status }: RecurringTopbarBadgeProps): React.JSX.Element {
  const t = useTranslations('dashboard.recurringApproval');
  const { labelKey, tone } = RECURRING_TOPBAR_BADGE[status];

  return <TopbarStatusBadge label={t(labelKey)} tone={tone} />;
}
