import { useTranslations } from 'next-intl';
import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { cn } from '@/shared/utils/cn';
import { renderConfirmStrong } from './ConfirmBlock';

interface DiscardSlugFieldProps {
  readonly tenantSlug: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  // Read-only while the request runs.
  readonly disabled: boolean;
  // Something is typed and it does not match the slug: the field message shows, the button stays blocked.
  readonly mismatch: boolean;
}

const FIELD_ID = 'discard-slug';
const HINT_ID = `${FIELD_ID}-hint`;
const SUBMITTING_ID = `${FIELD_ID}-submitting`;
const ERROR_ID = `${FIELD_ID}-error`;

// The id of the one line that is on screen: the error, the pending notice or the hint.
function describedByOf(mismatch: boolean, pending: boolean): string {
  if (mismatch) return ERROR_ID;
  return pending ? SUBMITTING_ID : HINT_ID;
}

// The typed confirmation of the discard: the manager types the tenant's own address. The message under
// the field is a field message (no ARIA role); the failure of the call is the pane's.
export function DiscardSlugField({
  tenantSlug,
  value,
  onChange,
  disabled,
  mismatch,
}: Readonly<DiscardSlugFieldProps>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.discard');
  return (
    <div className="space-y-1.5 border-t border-gray-100 pt-4">
      <Label htmlFor={FIELD_ID}>{t('confirmTitle')}</Label>
      <p className="mb-1.5 text-sm text-gray-700">
        {t.rich('confirmPrompt', { strong: renderConfirmStrong, slug: tenantSlug })}
      </p>
      <Input
        id={FIELD_ID}
        data-testid={FIELD_ID}
        value={value}
        readOnly={disabled}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={mismatch}
        aria-describedby={describedByOf(mismatch, disabled)}
        className={cn(mismatch && FIELD_INVALID_CLASS)}
        onChange={(event) => onChange(event.target.value)}
      />
      {disabled && (
        <p
          id={SUBMITTING_ID}
          className="text-[0.8125rem] text-gray-500"
          data-testid="discard-submitting-hint"
        >
          {t('submittingHint')}
        </p>
      )}
      {!mismatch && !disabled && (
        <p id={HINT_ID} className="text-[0.8125rem] text-gray-500">
          {t('confirmHint')}
        </p>
      )}
      <FieldFeedback id={ERROR_ID} testId="discard-slug-error">
        {mismatch ? t('slugMismatch') : undefined}
      </FieldFeedback>
    </div>
  );
}
