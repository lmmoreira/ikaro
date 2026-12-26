import { useTranslations } from 'next-intl';
import { renderConfirmStrong } from './ConfirmBlock';
import { TypedSlugField } from './TypedSlugField';

interface DiscardSlugFieldProps {
  readonly tenantSlug: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  // Read-only while the request runs.
  readonly disabled: boolean;
  // Something is typed and it does not match the slug: the field message shows, the button stays blocked.
  readonly mismatch: boolean;
}

// The typed confirmation of the discard: the manager types the tenant's own address.
export function DiscardSlugField({
  tenantSlug,
  ...field
}: Readonly<DiscardSlugFieldProps>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.discard');
  return (
    <TypedSlugField
      id="discard-slug"
      submittingTestId="discard-submitting-hint"
      errorTestId="discard-slug-error"
      title={t('confirmTitle')}
      prompt={t.rich('confirmPrompt', { strong: renderConfirmStrong, slug: tenantSlug })}
      hint={t('confirmHint')}
      mismatchText={t('slugMismatch')}
      submittingText={t('submittingHint')}
      {...field}
    />
  );
}
