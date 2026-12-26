import { useTranslations } from 'next-intl';
import type { BillingOperatorAccountDto } from '@ikaro/types';

// What the delete does, in the operator's words (UC-147): the account, what is erased, what is kept and
// the release of the address. Static copy: the backend owns every rule.
export function DeleteCopy({
  account,
}: Readonly<{ account: BillingOperatorAccountDto }>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.page.delete');
  return (
    <>
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-gray-900">{t('question')}</h2>
        <p className="text-sm text-gray-500">
          {account.name ?? account.slug}
          {account.slug === null ? '' : ` · @${account.slug}`}
        </p>
      </div>
      <p className="text-sm leading-6 text-gray-700">{t('warning')}</p>
      <section className="space-y-1">
        <h3 className="text-[0.6875rem] font-bold uppercase tracking-wider text-gray-500">
          {t('erasedTitle')}
        </h3>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
          <li>{t('erased.operational')}</li>
          <li>{t('erased.site')}</li>
          <li>{t('erased.billing')}</li>
        </ul>
      </section>
      <section className="space-y-1">
        <h3 className="text-[0.6875rem] font-bold uppercase tracking-wider text-gray-500">
          {t('keptTitle')}
        </h3>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
          <li>{t('kept.fiscal')}</li>
          <li>{t('kept.audit')}</li>
          <li>{t('kept.provider')}</li>
        </ul>
      </section>
      <p className="text-sm leading-6 text-gray-500">
        {t('release', { slug: account.slug ?? '' })}
      </p>
    </>
  );
}
