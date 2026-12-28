import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { BILLING_CANCEL_HREF } from '../model/billing-summary-actions';

const BILLING_PAGE = '/dashboard/billing';

interface DiscardRefusalProps {
  // The cancel is offered as the way out only while the summary says a cancel is possible.
  readonly canCancel: boolean;
  // The backend's own message when the refusal came from the call; none when the page was opened
  // directly for an account that cannot be discarded.
  readonly feedback: FeedbackModel | null;
}

// Desktop and mobile each render the controls, so the two copies carry different, static test ids.
function RefusalButtons({
  canCancel,
  cancelTestId,
  backTestId,
}: Readonly<{
  canCancel: boolean;
  cancelTestId: string;
  backTestId: string;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.discard');
  const tActions = useTranslations('dashboard.billing.actions');
  return (
    <div className="flex flex-col gap-2">
      {canCancel && (
        <Button asChild variant="destructive-outline" className="w-full">
          <Link href={BILLING_CANCEL_HREF} data-testid={cancelTestId}>
            {tActions('cancel')}
          </Link>
        </Button>
      )}
      <Button asChild variant="outline" className="w-full">
        <Link href={BILLING_PAGE} data-testid={backTestId}>
          {t('refusalBack')}
        </Link>
      </Button>
    </div>
  );
}

// Prototype 10d: the account cannot be discarded (ever paid, exempt, operator-suspended). The form is
// replaced by the refusal; the pane offers "Voltar" and, when it is possible, "Cancelar assinatura".
export function DiscardRefusal({
  canCancel,
  feedback,
}: Readonly<DiscardRefusalProps>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.discard');
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card data-testid="discard-refusal">
        <CardContent className="space-y-2 p-5 lg:p-6">
          <h2 className="text-sm font-semibold text-gray-900">{t('notAllowed.title')}</h2>
          <p className="text-sm leading-6 text-gray-700">{t('notAllowed.body')}</p>
        </CardContent>
      </Card>
      <ActionPane
        actions={
          <RefusalButtons
            canCancel={canCancel}
            cancelTestId="discard-refusal-cancel"
            backTestId="discard-refusal-back"
          />
        }
        mobileActions={
          <RefusalButtons
            canCancel={canCancel}
            cancelTestId="discard-refusal-cancel-mobile"
            backTestId="discard-refusal-back-mobile"
          />
        }
        feedback={feedback}
      />
    </div>
  );
}
