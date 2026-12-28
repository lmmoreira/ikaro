'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { FeatureKey } from '@ikaro/types';
import { Card, CardContent } from '@/shared/components/ui/card';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { FormActionPane } from '@/shared/components/ui/form-action-pane';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { NativeSelect } from '@/shared/components/ui/native-select';
import { Textarea } from '@/shared/components/ui/textarea';
import { ALL_FEATURES } from '@/shared/lib/billing/feature-registry';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useFeatureLabel } from '../../../hooks/useFeatureLabel';
import { useCreatePrice } from '../../../hooks/useOperatorPrices';
import {
  COUNTRY_CURRENCIES,
  currencyOfCountry,
  parseAmountToMinor,
} from '../../../model/price-change';

const LIST = '/dashboard/platform/prices';
const REASON_MAX = 500;
const COUNTRIES = Object.keys(COUNTRY_CURRENCIES);

// The plans a feature is sold in: the chatbot has two, every other feature one.
export function tiersOf(featureKey: FeatureKey): readonly string[] {
  return featureKey === 'CHATBOT' ? ['BASIC', 'PLUS'] : ['STANDARD'];
}

interface PriceCreateFormProps {
  readonly initialCountry: string;
}

type Field = 'amount' | 'reason';

// A price for a feature, country and plan that has none yet (UC-112). The country decides the currency,
// shown read-only, so the pair can never be chosen wrong; there is no preview, because a new price
// touches no existing subscription.
export function PriceCreateForm({
  initialCountry,
}: Readonly<PriceCreateFormProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.new');
  const tiers = useTranslations('dashboard.billing.tiers');
  const router = useRouter();
  const locale = useResolvedLocale();
  const label = useFeatureLabel();
  const create = useCreatePrice();
  const [featureKey, setFeatureKey] = useState<FeatureKey>(ALL_FEATURES[0] ?? 'HOTSITE');
  const [tier, setTier] = useState('STANDARD');
  const [country, setCountry] = useState(
    COUNTRIES.includes(initialCountry) ? initialCountry : 'BR',
  );
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<readonly Field[]>([]);
  const [failure, setFailure] = useState<unknown>(null);
  const currency = currencyOfCountry(country) ?? 'BRL';

  const error = (body: string): FeedbackModel => ({
    variant: 'error',
    title: t('failureTitle'),
    body,
    testId: 'create-feedback',
  });
  let feedback: FeedbackModel | null = null;
  if (invalid.length > 0) feedback = error(t('invalid'));
  else if (failure !== null) feedback = error(resolveErrorMessageFromApiError(failure, locale));

  function chooseFeature(next: FeatureKey): void {
    setFeatureKey(next);
    setTier(tiersOf(next)[0] ?? 'STANDARD');
  }

  async function submit(): Promise<void> {
    setFailure(null);
    const amountMinor = parseAmountToMinor(amount);
    const bad: Field[] = [];
    if (amountMinor === null) bad.push('amount');
    if (reason.trim() === '') bad.push('reason');
    setInvalid(bad);
    if (bad.length > 0 || amountMinor === null) return;
    try {
      await create.mutateAsync({
        featureKey,
        tier,
        countryCode: country,
        cycle: 'MONTHLY',
        amountMinor,
        currency,
        reason: reason.trim(),
      });
      const query = new URLSearchParams({
        done: 'create',
        country,
        name: `${label(featureKey, tier as 'STANDARD', 'sentence')} — ${country}`,
      });
      router.push(`${LIST}?${query.toString()}`);
    } catch (error_) {
      setFailure(error_);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0"
    >
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-gray-900">{t('title')}</h2>
            <p className="text-sm text-gray-500">{t('intro')}</p>
          </div>
          <div>
            <Label htmlFor="create-feature">{t('feature')}</Label>
            <NativeSelect
              id="create-feature"
              value={featureKey}
              onChange={(event) => chooseFeature(event.target.value as FeatureKey)}
              data-testid="create-feature"
            >
              {ALL_FEATURES.map((key) => (
                <option key={key} value={key}>
                  {label(key, 'STANDARD', 'row')}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="create-tier">{t('tier')}</Label>
            <NativeSelect
              id="create-tier"
              value={tier}
              onChange={(event) => setTier(event.target.value)}
              data-testid="create-tier"
            >
              {tiersOf(featureKey).map((option) => (
                <option key={option} value={option}>
                  {tiers(option)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="create-country">{t('country')}</Label>
            <NativeSelect
              id="create-country"
              value={country}
              onChange={(event) => setCountry(event.target.value)}
              data-testid="create-country"
            >
              {COUNTRIES.map((code) => (
                <option key={code} value={code}>
                  {t(`countries.${code}`)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="create-currency">{t('currency')}</Label>
            <Input id="create-currency" value={currency} readOnly data-testid="create-currency" />
          </div>
          <div>
            <Label htmlFor="create-amount">{t('amount.label', { currency })}</Label>
            <Input
              id="create-amount"
              inputMode="decimal"
              value={amount}
              aria-invalid={invalid.includes('amount')}
              aria-describedby={invalid.includes('amount') ? 'create-amount-error' : undefined}
              onChange={(event) => setAmount(event.target.value)}
              data-testid="create-amount"
            />
            <p className="mt-1.5 text-xs text-gray-500">{t('cycleMonthly')}</p>
            <FieldFeedback id="create-amount-error">
              {invalid.includes('amount') ? t('amount.required') : null}
            </FieldFeedback>
          </div>
          <div>
            <Label htmlFor="create-reason">{t('reason.label')}</Label>
            <Textarea
              id="create-reason"
              value={reason}
              maxLength={REASON_MAX}
              aria-invalid={invalid.includes('reason')}
              aria-describedby={invalid.includes('reason') ? 'create-reason-error' : undefined}
              onChange={(event) => setReason(event.target.value)}
              data-testid="create-reason"
            />
            <FieldFeedback id="create-reason-error">
              {invalid.includes('reason') ? t('reason.required') : null}
            </FieldFeedback>
          </div>
        </CardContent>
      </Card>
      <FormActionPane
        submitLabel={t('submit')}
        cancelLabel={t('cancel')}
        cancelHref={LIST}
        desktopSaveTestId="create-submit"
        mobileSaveTestId="create-submit-mobile"
        isSubmitting={create.isPending}
        feedback={feedback}
      />
    </form>
  );
}
