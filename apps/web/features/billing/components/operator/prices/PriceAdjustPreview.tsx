'use client';

import { useTranslations } from 'next-intl';
import type { BillingOperatorAdjustPreviewResponse } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { useFeatureLabel } from '../../../hooks/useFeatureLabel';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';

interface PriceAdjustPreviewProps {
  readonly preview: BillingOperatorAdjustPreviewResponse;
  readonly countryCode: string;
  readonly percent: number;
  readonly roundToMinor: number;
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
  const t = useTranslations('dashboard.platform.prices.adjust.preview');
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        className="w-full"
        disabled={pending}
        onClick={onApply}
        data-testid={applyTestId}
      >
        {pending ? t('applying') : t('apply')}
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

// The dry-run answer of an adjustment (UC-112): what each price becomes, who will be told and a few
// sample totals, with the plain statement that nothing was saved or sent. The apply repeats the same
// request with the preview's hash, so the backend refuses it if the prices moved meanwhile.
export function PriceAdjustPreview({
  preview,
  countryCode,
  percent,
  roundToMinor,
  formatters,
  onApply,
  onBack,
  pending,
  feedback,
}: Readonly<PriceAdjustPreviewProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.adjust.preview');
  const label = useFeatureLabel();
  const sign = percent > 0 ? '+' : '';

  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-gray-900">{t('title')}</h2>
            <p className="text-sm text-gray-500" data-testid="adjust-summary">
              {t('nothingSaved', {
                country: countryCode,
                percent: `${sign}${percent}%`,
                rounding: formatters.money(roundToMinor),
                date: formatters.day(preview.effectiveFrom),
              })}
            </p>
          </div>

          <ul
            className="divide-y divide-border rounded-md border border-border"
            data-testid="adjust-changes"
          >
            {preview.batchPreview.map((row) => (
              <li
                key={`${row.featureKey}-${row.tier}-${row.cycle}`}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
              >
                <span className="font-medium text-gray-900">
                  {label(row.featureKey, row.tier, 'row')}
                </span>
                <span className="text-gray-700">
                  {formatters.money(row.oldAmountMinor)} → {formatters.money(row.newAmountMinor)}
                </span>
              </li>
            ))}
          </ul>

          {preview.unchanged.length === 0 ? null : (
            <p className="text-xs text-gray-500" data-testid="adjust-unchanged">
              {t('unchanged', {
                items: preview.unchanged
                  .map((row) => label(row.featureKey, row.tier, 'row'))
                  .join(', '),
              })}
            </p>
          )}

          <section className="space-y-1.5 border-t border-gray-100 pt-4">
            <h3 className="text-[0.8125rem] font-semibold text-gray-900">{t('whoTitle')}</h3>
            <p className="text-sm text-gray-700" data-testid="adjust-tenants">
              {t('who', { count: preview.affectedTenants })}
            </p>
            {preview.sampleTenantTotals.length === 0 ? null : (
              <ul className="space-y-1 text-sm text-gray-600" data-testid="adjust-samples">
                {preview.sampleTenantTotals.map((sample, index) => (
                  <li key={sample.tenantId}>
                    {t('sample', {
                      index: index + 1,
                      oldTotal: formatters.money(sample.oldTotalMinor),
                      newTotal: formatters.money(sample.newTotalMinor),
                    })}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-gray-500">{t('invoicesUnchanged')}</p>
          </section>
        </CardContent>
      </Card>
      <ActionPane
        actions={
          <Buttons
            onApply={onApply}
            onBack={onBack}
            pending={pending}
            applyTestId="adjust-apply"
            backTestId="adjust-back"
          />
        }
        mobileActions={
          <Buttons
            onApply={onApply}
            onBack={onBack}
            pending={pending}
            applyTestId="adjust-apply-mobile"
            backTestId="adjust-back-mobile"
          />
        }
        feedback={feedback}
      />
    </div>
  );
}
