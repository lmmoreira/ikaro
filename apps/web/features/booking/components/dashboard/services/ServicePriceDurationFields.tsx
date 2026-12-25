'use client';

import { NumberInput } from '@/shared/components/ui/number-input';
import { Label } from '@/shared/components/ui/label';
import { useTranslations } from 'next-intl';
import { AlertTriangle } from 'lucide-react';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import type { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';

interface ServicePriceDurationFieldsProps {
  readonly priceAmount: string;
  readonly durationMinutes: string;
  readonly feedback: Pick<
    ReturnType<typeof useFormFeedback>,
    'fieldProps' | 'fieldErrors' | 'fieldErrorId'
  >;
  /** A legged service's duration is its legs' span, computed by the backend: shown, never edited. */
  readonly durationLocked?: boolean;
  readonly onPriceAmountChange: (value: string) => void;
  readonly onDurationMinutesChange: (value: string) => void;
}

// Extracted from ServiceFormFields (TD37-S5A) — the price and duration inputs are a cohesive
// "grid gap-4" pair with their own error/hint rendering, unrelated to the fields around them.
export function ServicePriceDurationFields({
  priceAmount,
  durationMinutes,
  feedback,
  durationLocked = false,
  onPriceAmountChange,
  onDurationMinutesChange,
}: ServicePriceDurationFieldsProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const tUnits = useTranslations('common.units');
  const { currencySymbol } = useFormatting();
  const { fieldProps, fieldErrors, fieldErrorId } = feedback;
  const priceError = fieldErrors.priceAmount;
  const durationError = fieldErrors.durationMinutes;
  let durationDescribedBy: string | undefined;
  if (durationError) durationDescribedBy = fieldErrorId('durationMinutes');
  else if (durationLocked) durationDescribedBy = 'service-duration-locked-hint';

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <Label htmlFor="service-price">{t('createPriceLabel')}</Label>
        <NumberInput
          id="service-price"
          data-testid="service-price-input"
          unit={currencySymbol}
          unitPosition="prefix"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={priceAmount}
          onChange={(event) => onPriceAmountChange(event.target.value)}
          placeholder={t('createPricePlaceholder')}
          {...fieldProps('priceAmount')}
          aria-describedby={priceError ? fieldErrorId('priceAmount') : 'service-price-warning'}
        />
        <FieldFeedback id={fieldErrorId('priceAmount')}>{priceError}</FieldFeedback>
        {!priceError && (
          <p
            id="service-price-warning"
            className="mt-1.5 flex items-center gap-1.5 text-sm text-amber-700"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {t('editPriceWarning')}
          </p>
        )}
      </div>

      <div>
        <Label htmlFor="service-duration">{t('createDurationLabel')}</Label>
        <NumberInput
          id="service-duration"
          data-testid="service-duration-input"
          unit={tUnits('minutes')}
          inputMode="numeric"
          min="1"
          step="1"
          value={durationMinutes}
          readOnly={durationLocked}
          aria-readonly={durationLocked || undefined}
          onChange={(event) => onDurationMinutesChange(event.target.value)}
          placeholder={t('createDurationPlaceholder')}
          {...fieldProps('durationMinutes')}
          aria-describedby={durationDescribedBy}
        />
        {durationLocked && (
          <p
            id="service-duration-locked-hint"
            data-testid="service-duration-locked-hint"
            className="mt-1.5 text-sm text-gray-500"
          >
            {t('durationLegsLockedHint')}
          </p>
        )}
        <FieldFeedback id={fieldErrorId('durationMinutes')}>{durationError}</FieldFeedback>
      </div>
    </div>
  );
}
