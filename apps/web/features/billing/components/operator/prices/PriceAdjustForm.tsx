'use client';

import { useTranslations } from 'next-intl';
import type { BillingOperatorPriceDto } from '@ikaro/types';
import { Card, CardContent } from '@/shared/components/ui/card';
import { Checkbox } from '@/shared/components/ui/checkbox';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { FormActionPane } from '@/shared/components/ui/form-action-pane';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { NativeSelect } from '@/shared/components/ui/native-select';
import { Textarea } from '@/shared/components/ui/textarea';
import { OperatorDateField } from '../OperatorDateField';
import { useFeatureLabel } from '../../../hooks/useFeatureLabel';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';
import {
  PRICE_INCREASE_MIN_DAYS,
  ROUND_TO_MINOR_OPTIONS,
  earliestEffectiveDate,
  parsePercent,
} from '../../../model/price-change';

const LIST = '/dashboard/platform/prices';
const REASON_MAX = 500;

export interface AdjustValues {
  readonly percent: string;
  readonly roundToMinor: number;
  readonly effectiveFrom: string;
  readonly reason: string;
  // `featureKey:tier` of every price left out of the adjustment.
  readonly excluded: readonly string[];
}

export type AdjustField = 'percent' | 'effectiveFrom' | 'reason';

export function excludeKey(price: Pick<BillingOperatorPriceDto, 'featureKey' | 'tier'>): string {
  return `${price.featureKey}:${price.tier}`;
}

interface PriceAdjustFormProps {
  readonly countryCode: string;
  readonly prices: readonly BillingOperatorPriceDto[];
  readonly values: AdjustValues;
  readonly onChange: (next: AdjustValues) => void;
  readonly onSubmit: () => void;
  readonly invalid: readonly AdjustField[];
  readonly pending: boolean;
  readonly feedback: FeedbackModel | null;
  readonly formatters: OperatorFormatters;
}

// The percentage adjustment (UC-112): the fields only. Every rule shown here is a hint (the minimum date
// in particular); the backend decides and answers with a typed `422` the page prints in the pane.
export function PriceAdjustForm({
  countryCode,
  prices,
  values,
  onChange,
  onSubmit,
  invalid,
  pending,
  feedback,
  formatters,
}: Readonly<PriceAdjustFormProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.adjust');
  const label = useFeatureLabel();
  const percent = parsePercent(values.percent);
  // A decrease needs only a future date; until the sign is known the stricter increase rule is hinted.
  const earliest = earliestEffectiveDate(formatters.today(), percent === null || percent > 0);
  const set = (patch: Partial<AdjustValues>): void => onChange({ ...values, ...patch });
  const bad = (field: AdjustField): boolean => invalid.includes(field);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="grid gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0"
    >
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-gray-900">{t('title')}</h2>
            <p className="text-sm text-gray-500">{t('intro')}</p>
          </div>

          {/* Locked while the preview runs: the request it was made for must not change under it. */}
          <fieldset disabled={pending} className="contents">
            <div>
              <Label htmlFor="adjust-country">{t('country')}</Label>
              <Input
                id="adjust-country"
                value={countryCode}
                readOnly
                data-testid="adjust-country"
              />
            </div>

            <div>
              <Label htmlFor="adjust-percent">{t('percent.label')}</Label>
              <Input
                id="adjust-percent"
                inputMode="decimal"
                value={values.percent}
                aria-invalid={bad('percent')}
                aria-describedby={bad('percent') ? 'adjust-percent-error' : undefined}
                onChange={(event) => set({ percent: event.target.value })}
                data-testid="adjust-percent"
              />
              <p className="mt-1.5 text-xs text-gray-500">{t('percent.hint')}</p>
              <FieldFeedback id="adjust-percent-error">
                {bad('percent') ? t('percent.required') : null}
              </FieldFeedback>
            </div>

            <div>
              <Label htmlFor="adjust-round">{t('round.label')}</Label>
              <NativeSelect
                id="adjust-round"
                value={String(values.roundToMinor)}
                onChange={(event) => set({ roundToMinor: Number(event.target.value) })}
                data-testid="adjust-round"
              >
                {ROUND_TO_MINOR_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {t(`round.option.${option}`, { amount: formatters.money(option) })}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div>
              <Label htmlFor="adjust-effective">{t('effective.label')}</Label>
              <OperatorDateField
                id="adjust-effective"
                testId="adjust-effective"
                min={earliest}
                value={values.effectiveFrom}
                invalid={bad('effectiveFrom')}
                errorId="adjust-effective-error"
                onChange={(effectiveFrom) => set({ effectiveFrom })}
              />
              <p className="mt-1.5 text-xs text-gray-500">
                {t('effective.hint', {
                  days: PRICE_INCREASE_MIN_DAYS,
                  today: formatters.day(formatters.today()),
                  date: formatters.day(earliest),
                })}
              </p>
              <FieldFeedback id="adjust-effective-error">
                {bad('effectiveFrom') ? t('effective.required') : null}
              </FieldFeedback>
            </div>

            <div>
              <Label htmlFor="adjust-reason">{t('reason.label')}</Label>
              <Textarea
                id="adjust-reason"
                value={values.reason}
                maxLength={REASON_MAX}
                aria-invalid={bad('reason')}
                aria-describedby={bad('reason') ? 'adjust-reason-error' : undefined}
                onChange={(event) => set({ reason: event.target.value })}
                data-testid="adjust-reason"
              />
              <p className="mt-1.5 text-xs text-gray-500">{t('reason.hint')}</p>
              <FieldFeedback id="adjust-reason-error">
                {bad('reason') ? t('reason.required') : null}
              </FieldFeedback>
            </div>

            <div>
              <p className="mb-1.5 text-sm font-semibold text-gray-900">{t('cycle.label')}</p>
              <p className="text-sm text-gray-700">
                {t('cycle.monthly')}{' '}
                <span className="text-xs text-gray-400">· {t('cycle.annualSoon')}</span>
              </p>
            </div>

            {prices.length === 0 ? null : (
              <fieldset>
                <legend className="mb-1.5 text-sm font-semibold text-gray-900">
                  {t('exclude.label')}
                </legend>
                <div className="space-y-1.5">
                  {prices.map((price) => {
                    const key = excludeKey(price);
                    return (
                      <label key={key} className="flex items-center gap-2 text-sm text-gray-700">
                        <Checkbox
                          checked={values.excluded.includes(key)}
                          onChange={(event) =>
                            set({
                              excluded: event.target.checked
                                ? [...values.excluded, key]
                                : values.excluded.filter((item) => item !== key),
                            })
                          }
                          data-testid="adjust-exclude"
                          data-price={key}
                        />
                        {label(price.featureKey, price.tier, 'row')}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
          </fieldset>
        </CardContent>
      </Card>
      <FormActionPane
        submitLabel={t('previewAction')}
        cancelLabel={t('cancel')}
        cancelHref={LIST}
        desktopSaveTestId="adjust-preview"
        mobileSaveTestId="adjust-preview-mobile"
        isSubmitting={pending}
        feedback={feedback}
      />
    </form>
  );
}
