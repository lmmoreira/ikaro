import { useTranslations } from 'next-intl';
import { ConfirmBlock, renderConfirmStrong } from './ConfirmBlock';

interface DiscardCopyProps {
  // The tenant's name for the first line of "what is erased"; empty when the session carries none.
  readonly tenantName: string;
  readonly tenantSlug: string;
}

// What the discard does (UC-141): what is erased, what stays and what comes after, in the three blocks
// of the confirmation card. It never promises an e-mail and states the 7-day copies.
export function DiscardCopy({
  tenantName,
  tenantSlug,
}: Readonly<DiscardCopyProps>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.discard');
  const values = { strong: renderConfirmStrong, name: tenantName, slug: tenantSlug };
  return (
    <>
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-gray-900">{t('heading')}</h2>
        <p className="text-sm text-gray-500">{t('subtitle')}</p>
      </div>
      <ConfirmBlock title={t('erasedTitle')}>
        <ul className="list-disc space-y-1 pl-5" data-testid="discard-erased">
          <li>{t.rich(tenantName === '' ? 'erased.business' : 'erased.businessNamed', values)}</li>
          <li>{t('erased.data')}</li>
          <li>{t('erased.settings')}</li>
        </ul>
        <p className="mt-2" data-testid="discard-timing">
          {t.rich('timing', values)}
        </p>
        <p className="mt-2" data-testid="discard-undo">
          {t('undo')}
        </p>
      </ConfirmBlock>
      <ConfirmBlock title={t('keptTitle')}>
        <ul className="list-disc space-y-1 pl-5" data-testid="discard-kept">
          <li>{t('kept.provider')}</li>
          <li>{t('kept.audit')}</li>
        </ul>
      </ConfirmBlock>
      <ConfirmBlock title={t('afterTitle')}>
        <ul className="list-disc space-y-1 pl-5" data-testid="discard-after">
          <li>{t.rich('after.slug', values)}</li>
          <li>{t.rich('after.trial', values)}</li>
        </ul>
      </ConfirmBlock>
    </>
  );
}
