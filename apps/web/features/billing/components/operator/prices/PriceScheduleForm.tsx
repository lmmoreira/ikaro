'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type {
  BillingOperatorPriceDto,
  BillingOperatorSchedulePreviewResponse,
  FeatureKey,
} from '@ikaro/types';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FeedbackMessage, type FeedbackModel } from '@/shared/components/ui/feedback-message';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { FormActionPane } from '@/shared/components/ui/form-action-pane';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { Textarea } from '@/shared/components/ui/textarea';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';
import type { OperatorScheduleRequest } from '../../../api/operator';
import { OperatorDateField } from '../OperatorDateField';
import { useFeatureLabel } from '../../../hooks/useFeatureLabel';
import { useOperatorFormatters } from '../../../hooks/useOperatorFormatters';
import {
  useOperatorPrices,
  useScheduleApply,
  useSchedulePreview,
} from '../../../hooks/useOperatorPrices';
import {
  PRICE_INCREASE_MIN_DAYS,
  currencyOfCountry,
  earliestEffectiveDate,
  parseAmountToMinor,
} from '../../../model/price-change';
import { PriceSchedulePreview } from './PriceSchedulePreview';

const LIST = '/dashboard/platform/prices';
const REASON_MAX = 500;

interface PriceScheduleFormProps {
  readonly featureKey: string;
  readonly countryCode: string;
  readonly tier: string;
}

type Field = 'amount' | 'effectiveFrom' | 'reason';

interface FormProps {
  readonly price: BillingOperatorPriceDto;
  readonly countryCode: string;
}

function ScheduleFlow({ price, countryCode }: Readonly<FormProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.schedule');
  const router = useRouter();
  const locale = useResolvedLocale();
  const label = useFeatureLabel();
  const f = useOperatorFormatters(price.currency, countryCode);
  const previewMutation = useSchedulePreview();
  const applyMutation = useScheduleApply();
  const [amount, setAmount] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<readonly Field[]>([]);
  const [preview, setPreview] = useState<BillingOperatorSchedulePreviewResponse | null>(null);
  // The exact request the preview was run with: confirming sends this, never the form's current fields.
  const [previewed, setPreviewed] = useState<OperatorScheduleRequest | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const locked = previewMutation.isPending;

  const amountMinor = parseAmountToMinor(amount);
  const name = label(price.featureKey, price.tier, 'sentence');
  // An increase needs 40 days of notice, a decrease only a future date: the hint follows the amount.
  const isIncrease =
    amountMinor === null || price.amountMinor === null || amountMinor > price.amountMinor;
  const earliest = earliestEffectiveDate(f.today(), isIncrease);
  const request = (): OperatorScheduleRequest | null =>
    amountMinor === null
      ? null
      : {
          featureKey: price.featureKey,
          tier: price.tier,
          countryCode,
          amountMinor,
          effectiveFrom,
          reason: reason.trim(),
        };

  const error = (body: string): FeedbackModel => ({
    variant: 'error',
    title: t('failureTitle'),
    body,
    testId: 'schedule-feedback',
  });
  let feedback: FeedbackModel | null = null;
  if (invalid.length > 0) feedback = error(t('invalid'));
  else if (failure !== null) feedback = error(resolveErrorMessageFromApiError(failure, locale));

  async function runPreview(): Promise<void> {
    setFailure(null);
    const bad: Field[] = [];
    if (amountMinor === null) bad.push('amount');
    if (effectiveFrom === '') bad.push('effectiveFrom');
    if (reason.trim() === '') bad.push('reason');
    setInvalid(bad);
    const body = request();
    if (bad.length > 0 || body === null) return;
    try {
      const result = await previewMutation.mutateAsync(body);
      setPreviewed(body);
      setPreview(result);
    } catch (error_) {
      setFailure(error_);
    }
  }

  async function apply(): Promise<void> {
    const body = previewed;
    if (body === null) return;
    setFailure(null);
    try {
      const done = await applyMutation.mutateAsync(body);
      const query = new URLSearchParams({
        done: 'schedule',
        country: countryCode,
        name,
        amount: String(body.amountMinor),
        date: body.effectiveFrom,
        tenants: String(done.affectedTenants),
      });
      router.push(`${LIST}?${query.toString()}`);
    } catch (error_) {
      setFailure(error_);
    }
  }

  if (preview !== null) {
    return (
      <PriceSchedulePreview
        name={name}
        countryCode={countryCode}
        preview={preview}
        formatters={f}
        onApply={() => void apply()}
        onBack={() => {
          setPreview(null);
          setPreviewed(null);
          setFailure(null);
        }}
        pending={applyMutation.isPending}
        feedback={feedback}
      />
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void runPreview();
      }}
      className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0"
    >
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <p className="text-sm text-gray-600">{t('intro')}</p>
          <div>
            <p className="text-sm font-semibold text-gray-900">{t('item')}</p>
            <p className="text-sm text-gray-700" data-testid="schedule-item">
              {name} · {countryCode} ·{' '}
              {price.amountMinor === null
                ? t('noCurrent')
                : t('current', { amount: f.money(price.amountMinor) })}
            </p>
          </div>
          <div>
            <Label htmlFor="schedule-amount">
              {t('amount.label', { currency: price.currency })}
            </Label>
            <Input
              id="schedule-amount"
              inputMode="decimal"
              value={amount}
              disabled={locked}
              aria-invalid={invalid.includes('amount')}
              aria-describedby={invalid.includes('amount') ? 'schedule-amount-error' : undefined}
              onChange={(event) => setAmount(event.target.value)}
              data-testid="schedule-amount"
            />
            <FieldFeedback id="schedule-amount-error">
              {invalid.includes('amount') ? t('amount.required') : null}
            </FieldFeedback>
          </div>
          <div>
            <Label htmlFor="schedule-effective">{t('effective.label')}</Label>
            <OperatorDateField
              id="schedule-effective"
              testId="schedule-effective"
              min={earliest}
              value={effectiveFrom}
              disabled={locked}
              invalid={invalid.includes('effectiveFrom')}
              errorId="schedule-effective-error"
              onChange={setEffectiveFrom}
            />
            <p className="mt-1.5 text-xs text-gray-500">
              {t('effective.hint', { days: PRICE_INCREASE_MIN_DAYS, date: f.day(earliest) })}
            </p>
            <FieldFeedback id="schedule-effective-error">
              {invalid.includes('effectiveFrom') ? t('effective.required') : null}
            </FieldFeedback>
          </div>
          <div>
            <Label htmlFor="schedule-reason">{t('reason.label')}</Label>
            <Textarea
              id="schedule-reason"
              value={reason}
              disabled={locked}
              maxLength={REASON_MAX}
              aria-invalid={invalid.includes('reason')}
              aria-describedby={invalid.includes('reason') ? 'schedule-reason-error' : undefined}
              onChange={(event) => setReason(event.target.value)}
              data-testid="schedule-reason"
            />
            <FieldFeedback id="schedule-reason-error">
              {invalid.includes('reason') ? t('reason.required') : null}
            </FieldFeedback>
          </div>
        </CardContent>
      </Card>
      <FormActionPane
        submitLabel={t('preview')}
        cancelLabel={t('cancel')}
        cancelHref={LIST}
        desktopSaveTestId="schedule-preview"
        mobileSaveTestId="schedule-preview-mobile"
        isSubmitting={previewMutation.isPending}
        feedback={feedback}
      />
    </form>
  );
}

// One exact price scheduled for a date (UC-112): the form, then the dry-run preview, then the apply. The
// price is looked up in the country's list (there is no read of one price); a path that names no price
// of that country is "not found", not a form for something that does not exist.
export function PriceScheduleForm({
  featureKey,
  countryCode,
  tier,
}: Readonly<PriceScheduleFormProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.schedule');
  const query = useOperatorPrices(countryCode);
  const price = query.data?.items.find(
    (item) => item.featureKey === (featureKey as FeatureKey) && item.tier === tier,
  );
  const label = useFeatureLabel();

  if (query.isError) {
    return (
      <FeedbackMessage
        title={t('loadErrorTitle')}
        onRetry={() => void query.refetch()}
        retryLabel={t('retry')}
        testId="schedule-load-error"
      >
        {t('loadErrorBody')}
      </FeedbackMessage>
    );
  }
  if (query.data === undefined) {
    return (
      <div
        aria-busy="true"
        data-testid="schedule-skeleton"
        className="h-72 animate-pulse rounded-lg bg-gray-100"
      />
    );
  }
  if (price === undefined || currencyOfCountry(countryCode) === null) {
    return (
      <FeedbackMessage title={t('notFoundTitle')} testId="schedule-not-found">
        {t('notFoundBody')}
      </FeedbackMessage>
    );
  }
  return (
    <>
      <TopbarStatusBadge
        label={price.selectable ? t('offered') : t('notOffered')}
        tone={price.selectable ? 'success' : 'slate'}
      />
      <span className="sr-only">{label(price.featureKey, price.tier, 'sentence')}</span>
      <ScheduleFlow price={price} countryCode={countryCode} />
    </>
  );
}
