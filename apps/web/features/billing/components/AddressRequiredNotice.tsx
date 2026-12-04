import { useTranslations } from 'next-intl';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { Notice } from '@/shared/components/ui/notice';
import type { BillingFormatters } from '../model/billing-format';

interface AddressRequiredNoticeProps {
  readonly summary: BillingSummaryReadyResponse;
  readonly f: BillingFormatters;
  // Opens the Dados tab. Absent on the Dados tab itself, where the form is already in front of the
  // manager.
  readonly onFill?: () => void;
}

// The billing address is missing, and an account that pays needs it to be billed (UC-118; prototypes
// 02e and 02f). During the trial it says when the account is suspended if nothing changes, and that
// nothing else is required until then.
export function AddressRequiredNotice({
  summary,
  f,
  onFill,
}: AddressRequiredNoticeProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.identity.addressRequired');
  const trialEnd =
    summary.status === 'TRIALING' && summary.trialEndsAt !== null
      ? f.instant(summary.trialEndsAt)
      : null;
  return (
    <Notice variant="warning" title={t('title')} testId="billing-notice-address-required">
      <p>{t('body')}</p>
      {trialEnd !== null && <p>{t('trialEnd', { date: trialEnd })}</p>}
      {onFill && (
        <div className="pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onFill}
            data-testid="billing-address-required-action"
          >
            {t('action')}
          </Button>
        </div>
      )}
    </Notice>
  );
}
