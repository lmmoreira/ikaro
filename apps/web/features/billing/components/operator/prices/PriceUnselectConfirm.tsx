'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { BillingOperatorPriceDto, FeatureKey } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FeedbackMessage, type FeedbackModel } from '@/shared/components/ui/feedback-message';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Label } from '@/shared/components/ui/label';
import { Textarea } from '@/shared/components/ui/textarea';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';
import { useFeatureLabel } from '../../../hooks/useFeatureLabel';
import { useOperatorFormatters } from '../../../hooks/useOperatorFormatters';
import { useHidePrice, useOperatorPrices } from '../../../hooks/useOperatorPrices';

const LIST = '/dashboard/platform/prices';
const REASON_MAX = 500;

interface PriceUnselectConfirmProps {
  readonly featureKey: string;
  readonly countryCode: string;
  readonly tier: string;
}

function Confirm({
  price,
  countryCode,
}: Readonly<{ price: BillingOperatorPriceDto; countryCode: string }>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.unselect');
  const router = useRouter();
  const locale = useResolvedLocale();
  const label = useFeatureLabel();
  const f = useOperatorFormatters(price.currency);
  const hide = useHidePrice();
  const [reason, setReason] = useState('');
  const [missingReason, setMissingReason] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const name = label(price.featureKey, price.tier, 'sentence');

  const paneError = (body: string): FeedbackModel => ({
    variant: 'error',
    title: t('failureTitle'),
    body,
    testId: 'unselect-feedback',
  });
  let feedback: FeedbackModel | null = null;
  if (missingReason) feedback = paneError(t('reason.required'));
  else if (failure !== null) feedback = paneError(resolveErrorMessageFromApiError(failure, locale));

  async function confirm(): Promise<void> {
    setFailure(null);
    const trimmed = reason.trim();
    setMissingReason(trimmed === '');
    if (trimmed === '') return;
    try {
      await hide.mutateAsync({
        featureKey: price.featureKey,
        tier: price.tier,
        countryCode,
        cycle: 'MONTHLY',
        reason: trimmed,
      });
      const query = new URLSearchParams({ done: 'unselect', country: countryCode, name });
      router.push(`${LIST}?${query.toString()}`);
    } catch (error_) {
      setFailure(error_);
    }
  }

  const buttons = (confirmTestId: string): React.JSX.Element => (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="destructive"
        className="w-full"
        disabled={hide.isPending}
        onClick={() => void confirm()}
        data-testid={confirmTestId}
      >
        {t('confirm')}
      </Button>
      <Button asChild variant="outline" className="w-full">
        <Link href={LIST}>{t('cancel')}</Link>
      </Button>
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-gray-900">{t('question')}</h2>
            <p className="text-sm text-gray-500" data-testid="unselect-item">
              {name} · {countryCode}
              {price.amountMinor === null ? '' : ` · ${f.money(price.amountMinor)}${t('perMonth')}`}
            </p>
          </div>
          <p className="text-sm leading-6 text-gray-700">{t('explain')}</p>
          <div>
            <Label htmlFor="unselect-reason">{t('reason.label')}</Label>
            <Textarea
              id="unselect-reason"
              value={reason}
              maxLength={REASON_MAX}
              aria-invalid={missingReason}
              aria-describedby={missingReason ? 'unselect-reason-error' : undefined}
              onChange={(event) => setReason(event.target.value)}
              data-testid="unselect-reason"
            />
            <FieldFeedback id="unselect-reason-error">
              {missingReason ? t('reason.required') : null}
            </FieldFeedback>
          </div>
        </CardContent>
      </Card>
      <ActionPane
        actions={buttons('unselect-confirm')}
        mobileActions={buttons('unselect-confirm-mobile')}
        feedback={feedback}
      />
    </div>
  );
}

// Stops offering a price to new subscribers (UC-112 A2): whoever has it keeps being billed the same
// amount. A price that is already not offered has nothing left to stop, so the page says so.
export function PriceUnselectConfirm({
  featureKey,
  countryCode,
  tier,
}: Readonly<PriceUnselectConfirmProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.unselect');
  const query = useOperatorPrices(countryCode);
  const price = query.data?.items.find(
    (item) => item.featureKey === (featureKey as FeatureKey) && item.tier === tier,
  );

  if (query.isError) {
    return (
      <FeedbackMessage
        title={t('loadErrorTitle')}
        onRetry={() => void query.refetch()}
        retryLabel={t('retry')}
        testId="unselect-load-error"
      >
        {t('loadErrorBody')}
      </FeedbackMessage>
    );
  }
  if (query.data === undefined) {
    return (
      <div
        aria-busy="true"
        data-testid="unselect-skeleton"
        className="h-72 animate-pulse rounded-lg bg-gray-100"
      />
    );
  }
  if (price === undefined) {
    return (
      <FeedbackMessage title={t('notFoundTitle')} testId="unselect-not-found">
        {t('notFoundBody')}
      </FeedbackMessage>
    );
  }
  if (!price.selectable) {
    return (
      <FeedbackMessage title={t('alreadyTitle')} testId="unselect-already">
        {t('alreadyBody')}
      </FeedbackMessage>
    );
  }
  return (
    <>
      <TopbarStatusBadge label={t('offered')} tone="success" />
      <Confirm price={price} countryCode={countryCode} />
    </>
  );
}
