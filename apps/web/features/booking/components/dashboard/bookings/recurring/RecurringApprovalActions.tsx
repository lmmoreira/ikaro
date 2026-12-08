'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/shared/components/ui/button';
import { ActionPane } from '@/shared/components/ui/action-pane';

interface RecurringApprovalActionsProps {
  readonly backHref: string;
  // The request can still be decided: show the decision buttons (otherwise only the way back).
  readonly canDecide: boolean;
  // "Aprovar" is offered (it is not when approving can no longer work, e.g. every date has passed).
  readonly canApprove: boolean;
  // A previous approval attempt failed: the button reads "Tentar aprovar de novo".
  readonly isRetry: boolean;
  readonly isSubmitting: boolean;
  readonly onApprove: () => void;
  readonly onReject: () => void;
}

export function RecurringApprovalActions({
  backHref,
  canDecide,
  canApprove,
  isRetry,
  isSubmitting,
  onApprove,
  onReject,
}: RecurringApprovalActionsProps): React.JSX.Element {
  const t = useTranslations('dashboard.recurringApproval');
  const commonT = useTranslations('common');

  return (
    <ActionPane
      actions={
        <div className="space-y-3">
          {canDecide ? (
            <>
              {canApprove ? (
                <Button
                  type="button"
                  className="w-full"
                  disabled={isSubmitting}
                  onClick={onApprove}
                >
                  {isRetry ? t('retryApprove') : t('approveButton')}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="destructive-outline"
                className="w-full"
                disabled={isSubmitting}
                onClick={onReject}
              >
                {t('rejectButton')}
              </Button>
            </>
          ) : null}
          <Button asChild variant={canDecide ? 'surface' : 'default'} className="w-full">
            <Link href={backHref}>{commonT('back')}</Link>
          </Button>
        </div>
      }
    />
  );
}
