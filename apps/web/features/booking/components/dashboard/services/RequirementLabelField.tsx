'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import type { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { cn } from '@/shared/utils/cn';

// The backend's label limit (`ResourceRequirementSchema`).
const LABEL_MAX_LENGTH = 80;

function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return (node) => {
    refs.forEach((ref) => {
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.RefObject<T | null>).current = node;
    });
  };
}

interface RequirementLabelFieldProps {
  readonly idBase: string;
  // The backend `field` path of this row's label (`resourceRequirements.<i>.label`).
  readonly path: string;
  readonly value: string;
  // The message to show (a form hint or the backend's answer), or undefined for the plain hint.
  readonly message: string | undefined;
  readonly feedback: Pick<ReturnType<typeof useFormFeedback>, 'fieldProps' | 'fieldErrorId'>;
  readonly inputRef?: React.Ref<HTMLInputElement>;
  readonly onChange: (value: string) => void;
}

// The tenant-entered name of one requirement of a repeated type ("Kit de iluminação"). Without a
// message it shows the plain hint; with one, the error replaces the hint and describes the input.
export function RequirementLabelField({
  idBase,
  path,
  value,
  message,
  feedback,
  inputRef,
  onChange,
}: RequirementLabelFieldProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const fieldProps = feedback.fieldProps(path);
  return (
    <div>
      <Label
        htmlFor={`${idBase}-label`}
        className="mb-1 text-xs uppercase tracking-wide text-gray-500"
      >
        {t('requirementLabelField')}
      </Label>
      <Input
        id={`${idBase}-label`}
        data-testid="requirement-label"
        value={value}
        maxLength={LABEL_MAX_LENGTH}
        onChange={(event) => onChange(event.target.value)}
        {...fieldProps}
        ref={mergeRefs(fieldProps.ref, inputRef)}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? feedback.fieldErrorId(path) : `${idBase}-label-hint`}
        className={cn(message && FIELD_INVALID_CLASS)}
      />
      {message ? (
        <FieldFeedback id={feedback.fieldErrorId(path)} testId="requirement-label-error">
          {message}
        </FieldFeedback>
      ) : (
        <p id={`${idBase}-label-hint`} className="mt-1 text-xs text-gray-500">
          {t('requirementLabelHint')}
        </p>
      )}
    </div>
  );
}
