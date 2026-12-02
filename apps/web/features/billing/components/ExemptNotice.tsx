import { useTranslations } from 'next-intl';
import { Notice } from '@/shared/components/ui/notice';

// UC-117 A7: shown above every tab of an exempt account, which has no charges, no plan to edit and
// no action to take.
export function ExemptNotice(): React.JSX.Element {
  const t = useTranslations('dashboard.billing.exempt');
  return (
    <Notice variant="neutral" title={t('title')} testId="billing-exempt-notice">
      {t('body')}
    </Notice>
  );
}
