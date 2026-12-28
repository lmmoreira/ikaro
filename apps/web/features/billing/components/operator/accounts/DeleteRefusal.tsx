import Link from 'next/link';
import { useContext } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingOperatorAccountDto } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { createBillingFormatters } from '../../../model/billing-format';
import type { DeleteRefusal as DeleteRefusalKind } from '../../../model/account-actions';

const LIST = '/dashboard/platform/accounts';

const KEY: Readonly<Record<DeleteRefusalKind, string>> = {
  OWN: 'own',
  IN_PROGRESS: 'inProgress',
  EXEMPT: 'exempt',
  NOT_SUSPENDED: 'notSuspended',
  TOO_SOON: 'tooSoon',
  UNAVAILABLE: 'unavailable',
};

function RefusalButtons({
  account,
  refusal,
  mobile,
}: Readonly<{
  account: BillingOperatorAccountDto;
  refusal: DeleteRefusalKind;
  mobile: boolean;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts');
  const job = account.purgeJob;
  return (
    <div className="flex flex-col gap-2">
      {refusal === 'IN_PROGRESS' && job !== null ? (
        <Button asChild className="w-full">
          <Link
            href={`${LIST}/${account.tenantId}/purge?job=${encodeURIComponent(job.id)}`}
            data-testid={mobile ? 'delete-refusal-progress-mobile' : 'delete-refusal-progress'}
          >
            {t('row.viewProgress')}
          </Link>
        </Button>
      ) : null}
      <Button asChild variant="outline" className="w-full">
        <Link
          href={LIST}
          data-testid={mobile ? 'delete-refusal-back-mobile' : 'delete-refusal-back'}
        >
          {t('page.delete.refusalBack')}
        </Link>
      </Button>
    </div>
  );
}

// The delete page for an account that cannot be deleted (UC-147 A3, A6, A8): the form is replaced by the
// reason, in the order the backend decides it, and the pane offers the way out ("Voltar", or the job's
// progress when one already runs). Opened directly, or reached by a stale list that the backend refused.
export function DeleteRefusal({
  account,
  refusal,
}: Readonly<{
  account: BillingOperatorAccountDto;
  refusal: DeleteRefusalKind;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.page.delete.refusal');
  const { locale, dateFormat, timezone } = useContext(FormattingContext);
  const date =
    account.deleteAvailableAt === null
      ? ''
      : createBillingFormatters({ locale, dateFormat, currency: 'BRL', timezone }).instant(
          account.deleteAvailableAt,
        );
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card data-testid="delete-refusal" data-refusal={refusal}>
        <CardContent className="space-y-2 p-5 lg:p-6">
          <h2 className="text-lg font-bold text-gray-900">
            {t(`${KEY[refusal]}.title`, { date })}
          </h2>
          <p className="text-sm text-gray-500">
            {account.name ?? account.slug}
            {account.slug === null ? '' : ` · @${account.slug}`}
          </p>
          <p className="text-sm leading-6 text-gray-700">{t(`${KEY[refusal]}.body`, { date })}</p>
        </CardContent>
      </Card>
      <ActionPane
        actions={<RefusalButtons account={account} refusal={refusal} mobile={false} />}
        mobileActions={<RefusalButtons account={account} refusal={refusal} mobile />}
      />
    </div>
  );
}
