'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Label } from '@/shared/components/ui/label';
import { NumberInput } from '@/shared/components/ui/number-input';
import type { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { cn } from '@/shared/utils/cn';

interface RequirementQuantityFieldProps {
  readonly idBase: string;
  // The backend `field` path of this row's quantity (`resourceRequirements.<i>.requiredQuantity`).
  readonly path: string;
  readonly value: number;
  // The number of candidates when the quantity asks for more of them than exist, else null.
  readonly exceedsCandidates: number | null;
  // Whether the row also carries the combined-demand error, which describes this field too.
  readonly hasDemandError: boolean;
  readonly feedback: Pick<ReturnType<typeof useFormFeedback>, 'fieldProps' | 'fieldErrors'>;
  readonly onChange: (raw: string) => void;
}

// "Quantidade necessária": the backend's answer for the row wins over the form's own bound.
export function RequirementQuantityField({
  idBase,
  path,
  value,
  exceedsCandidates,
  hasDemandError,
  feedback,
  onChange,
}: RequirementQuantityFieldProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const tUnits = useTranslations('common.units');
  const exceeds =
    exceedsCandidates === null
      ? undefined
      : t('resourceQuantityExceedsCandidates', { quantity: value, count: exceedsCandidates });
  const message = feedback.fieldErrors[path] ?? exceeds;
  const errorId = `${idBase}-quantity-error`;
  const describedBy = [message && errorId, hasDemandError && `${idBase}-demand-error`];
  return (
    <div>
      <Label
        htmlFor={`${idBase}-quantity`}
        className="mb-1 text-xs uppercase tracking-wide text-gray-500"
      >
        {t('resourceQuantityLabel')}
      </Label>
      <NumberInput
        id={`${idBase}-quantity`}
        unit={tUnits('quantity')}
        min={1}
        data-testid="resource-type-quantity"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...feedback.fieldProps(path)}
        aria-invalid={message || hasDemandError ? true : undefined}
        aria-describedby={describedBy.filter(Boolean).join(' ') || undefined}
        wrapperClassName="w-28"
        className={cn('py-1.5', message && FIELD_INVALID_CLASS)}
      />
      <FieldFeedback id={errorId} testId="resource-type-quantity-error">
        {message}
      </FieldFeedback>
    </div>
  );
}
