'use client';

import { useTranslations } from 'next-intl';
import { Card } from '@/shared/components/ui/card';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';

interface BillingRouteErrorProps {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}

// A render crash of the billing page. A failed read never gets here (the page shows its own retry),
// and this boundary sits inside the layout, so the dashboard shell stays around it.
export default function BillingRouteError({
  error: _error,
  reset,
}: BillingRouteErrorProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');

  return (
    <section className="mx-auto w-full max-w-lg py-10">
      <Card className="p-5 shadow-none">
        <FeedbackMessage
          title={t('loadErrorTitle')}
          onRetry={reset}
          retryLabel={t('retry')}
          testId="billing-route-error"
        >
          {t('loadErrorBody')}
        </FeedbackMessage>
      </Card>
    </section>
  );
}
