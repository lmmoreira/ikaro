import { useTranslations } from 'next-intl';
import { Notice } from '@/shared/components/ui/notice';

// UC-117 A7: what every tab of an exempt account shows, and nothing else: it has no charges, no plan
// to edit and no action to take.
export function ExemptNotice(): React.JSX.Element {
  const t = useTranslations('dashboard.billing.exempt');
  return (
    <Notice variant="neutral" title={t('title')} testId="billing-exempt-notice">
      {t('body')}
    </Notice>
  );
}
