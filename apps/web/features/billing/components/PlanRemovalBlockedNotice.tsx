'use client';

import { useTranslations } from 'next-intl';
import type { BillingFeatureInUseBlocker } from '@ikaro/types';
import { Notice } from '@/shared/components/ui/notice';
import type { BillingFormatters } from '../model/billing-format';

interface PlanRemovalBlockedNoticeProps {
  // The catalog message of `BILLING_FEATURE_IN_USE`: the counts of bookings and recurring schedules
  // and the day the removal would take effect, already written.
  readonly message: string;
  // What blocks it (at most 10, bookings first): a kind and a day each, never customer data.
  readonly blockers: readonly BillingFeatureInUseBlocker[];
  readonly f: BillingFormatters;
}

// Under the Agendamento row when removing it was refused because live commitments extend past the
// day it would end (UC-136 A11, prototype `08i`): it names what blocks the removal. The pane carries
// the same refusal as the save result; this one stays beside the switch it is about.
export function PlanRemovalBlockedNotice({
  message,
  blockers,
  f,
}: PlanRemovalBlockedNoticeProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.plan.inUse');
  return (
    <Notice variant="warning" title={t('title')} testId="billing-plan-in-use">
      <p>{message}</p>
      {blockers.length > 0 && (
        <ul className="list-disc pl-5" data-testid="billing-plan-in-use-blockers">
          {blockers.map((blocker) => (
            <li key={`${blocker.category}-${blocker.id}`}>
              {t(`blockers.${blocker.category}`, { date: f.day(blocker.date) })}
            </li>
          ))}
        </ul>
      )}
    </Notice>
  );
}
