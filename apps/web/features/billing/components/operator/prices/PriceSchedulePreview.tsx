'use client';

import { useTranslations } from 'next-intl';
import type { BillingOperatorSchedulePreviewResponse } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';

interface PriceSchedulePreviewProps {
  readonly name: string;
  readonly countryCode: string;
  readonly preview: BillingOperatorSchedulePreviewResponse;
  readonly formatters: OperatorFormatters;
  readonly onApply: () => void;
  readonly onBack: () => void;
  readonly pending: boolean;
  readonly feedback: FeedbackModel | null;
}

function Buttons({
  onApply,
  onBack,
  pending,
  applyTestId,
  backTestId,
}: Readonly<{
  onApply: () => void;
  onBack: () => void;
  pending: boolean;
  applyTestId: string;
  backTestId: string;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.schedule');
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        className="w-full"
        disabled={pending}
        onClick={onApply}
        data-testid={applyTestId}
      >
        {t('apply')}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={pending}
        onClick={onBack}
        data-testid={backTestId}
      >
        {t('back')}
      </Button>
    </div>
  );
}

// The dry-run answer of one scheduled price (UC-112): the change, the date and who will be told, with
// the plain statement that nothing was saved or sent yet.
export function PriceSchedulePreview({
  name,
  countryCode,
  preview,
  formatters,
  onApply,
  onBack,
  pending,
  feedback,
}: Readonly<PriceSchedulePreviewProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.schedule');
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card>
        <CardContent className="space-y-3 p-5 lg:p-6">
          <h2 className="text-sm font-semibold text-gray-900">{t('previewTitle')}</h2>
          <p className="text-sm text-gray-500">{t('nothingSaved')}</p>
          <p className="text-sm text-gray-900" data-testid="schedule-change">
            {name} · {countryCode}: {formatters.money(preview.oldAmountMinor)} →{' '}
            {formatters.money(preview.newAmountMinor)}
            {t('perMonth')} · {formatters.day(preview.effectiveFrom)}
          </p>
          <p className="text-sm text-gray-700" data-testid="schedule-tenants">
            {t('who', { count: preview.affectedTenants })}
          </p>
        </CardContent>
      </Card>
      <ActionPane
        actions={
          <Buttons
            onApply={onApply}
            onBack={onBack}
            pending={pending}
            applyTestId="schedule-apply"
            backTestId="schedule-back"
          />
        }
        mobileActions={
          <Buttons
            onApply={onApply}
            onBack={onBack}
            pending={pending}
            applyTestId="schedule-apply-mobile"
            backTestId="schedule-back-mobile"
          />
        }
        feedback={feedback}
      />
    </div>
  );
}
