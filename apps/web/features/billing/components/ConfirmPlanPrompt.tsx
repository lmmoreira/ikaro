'use client';

import { useTranslations } from 'next-intl';
import { Notice } from '@/shared/components/ui/notice';
import type { BillingFormatters } from '../model/billing-format';

interface ConfirmPlanPromptProps {
  // The day the plan is confirmed for the manager when they do not (`planConfirmationFallbackAt`).
  readonly fallbackAt: string | null;
  readonly f: BillingFormatters;
}

// The trial's plan is not confirmed yet (UC-136 A3, prototypes `08b` and `09`): the first charge is
// only issued once it is, and it uses the selection below. Says what happens if nothing is done.
export function ConfirmPlanPrompt({ fallbackAt, f }: ConfirmPlanPromptProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.plan.notice.trial');
  return (
    <Notice variant="info" title={t('title')} testId="billing-plan-confirm-prompt">
      <p>{t('body')}</p>
      {fallbackAt !== null && <p>{t('fallback', { date: f.day(fallbackAt) })}</p>}
    </Notice>
  );
}
