import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';

// The two states a billing confirmation page draws before it has a trustworthy reading of the summary.
// `ui/` has no skeleton primitive: inline `animate-pulse` blocks, like the billing page's own.
export function ConfirmSkeleton({ testId }: Readonly<{ testId: string }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  return (
    <div
      className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      aria-busy="true"
      data-testid={testId}
    >
      <p className="sr-only">{t('loading')}</p>
      <div className="h-72 animate-pulse rounded-lg bg-gray-100" />
      <div className="hidden h-32 animate-pulse rounded-lg bg-gray-100 lg:block" />
    </div>
  );
}

export function ConfirmLoadError({
  testId,
  onRetry,
}: Readonly<{ testId: string; onRetry: () => void }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.page');
  return (
    <Card>
      <CardContent className="p-5 lg:p-6">
        <FeedbackMessage
          title={t('loadErrorTitle')}
          onRetry={onRetry}
          retryLabel={t('retry')}
          testId={testId}
        >
          {t('loadErrorBody')}
        </FeedbackMessage>
      </CardContent>
    </Card>
  );
}
