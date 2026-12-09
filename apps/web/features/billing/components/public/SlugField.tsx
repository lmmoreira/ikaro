'use client';

import { useTranslations } from 'next-intl';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BRANDED_FEEDBACK_SURFACE } from '@/shared/components/hotsite/branded-feedback-palette';
import { BrandedInput } from '@/shared/components/hotsite/branded-input';
import type { SlugAvailability } from '../../hooks/useSlugAvailability';

interface SlugFieldProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly availability: SlugAvailability;
  // The site's host shown before the slug and in the preview (`ikaro.app/`).
  readonly host: string;
  // A refusal of the submit (taken after the check, reserved, invalid) beats the live status.
  readonly error?: string;
  readonly errorId: string;
  readonly binding?: {
    readonly ref?: React.Ref<HTMLInputElement>;
    readonly 'aria-invalid'?: true;
    readonly 'aria-describedby'?: string;
  };
  readonly onSuggestion: (slug: string) => void;
}

function LiveStatus({
  availability,
  id,
}: {
  readonly availability: SlugAvailability;
  readonly id: string;
}): React.JSX.Element | null {
  const t = useTranslations('hotsite.ikaroTrial.form.slug');
  const { check } = availability;
  switch (check.status) {
    case 'idle':
      return null;
    case 'checking':
      return <p className="mt-1.5 text-[0.8125rem] opacity-70">{t('checking')}</p>;
    case 'paused':
      return <p className="mt-1.5 text-[0.8125rem] opacity-70">{t('paused')}</p>;
    case 'error':
      return <p className="mt-1.5 text-[0.8125rem] opacity-70">{t('checkError')}</p>;
    case 'available':
      return (
        <p
          className="mt-1.5 inline-block rounded px-1.5 text-[0.8125rem] font-medium"
          style={{ color: '#166534', backgroundColor: BRANDED_FEEDBACK_SURFACE }}
          data-testid="slug-available"
        >
          {t('available')}
        </p>
      );
    case 'taken':
    case 'reserved':
      return <BrandedFieldFeedback id={id}>{t(check.status)}</BrandedFieldFeedback>;
    case 'invalid':
      return <BrandedFieldFeedback id={id}>{t(`invalid.${check.reason}`)}</BrandedFieldFeedback>;
  }
}

// The site address (UC-127, UC-128): the slug with its live availability and, for a taken or
// reserved one, up to three alternatives the backend has already reported free.
export function SlugField({
  value,
  onChange,
  availability,
  host,
  error,
  errorId,
  binding,
  onSuggestion,
}: SlugFieldProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.form.slug');
  const blocked = availability.check.status === 'taken' || availability.check.status === 'reserved';
  const liveId = `${errorId}-live`;
  return (
    <div className="mb-5" data-testid="slug-field">
      <label htmlFor="trial-slug" className="mb-1.5 block text-sm font-semibold">
        {t('label')}
      </label>
      <div className="flex items-stretch">
        <span
          className="flex items-center border border-r-0 px-3 text-sm"
          style={{
            borderColor: 'var(--ba-field-border)',
            borderRadius: 'var(--ba-radius) 0 0 var(--ba-radius)',
          }}
        >
          {host}/
        </span>
        <BrandedInput
          id="trial-slug"
          data-testid="trial-slug"
          value={value}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          invalid={Boolean(error)}
          className="w-full px-3.5 py-2.5"
          style={{ borderRadius: '0 var(--ba-radius) var(--ba-radius) 0' }}
          onChange={(event) => onChange(event.target.value)}
          {...binding}
          aria-describedby={binding?.['aria-describedby'] ?? (error ? undefined : liveId)}
        />
      </div>
      {error ? (
        <BrandedFieldFeedback id={errorId}>{error}</BrandedFieldFeedback>
      ) : (
        <div id={liveId} aria-live="polite">
          <LiveStatus availability={availability} id={`${liveId}-message`} />
        </div>
      )}
      {blocked && availability.suggestions.length > 0 && (
        <div className="mt-2 text-[0.8125rem]" data-testid="slug-suggestions">
          <span className="opacity-70">{t('suggestions')}</span>{' '}
          {availability.suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="mr-2 cursor-pointer font-semibold underline"
              style={{ color: 'var(--ba-primary)' }}
              onClick={() => onSuggestion(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}
      {value.trim() && (
        <p className="mt-1.5 text-[0.8125rem] opacity-70">
          {t('preview', { url: `${host}/${value.trim()}` })}
        </p>
      )}
    </div>
  );
}
