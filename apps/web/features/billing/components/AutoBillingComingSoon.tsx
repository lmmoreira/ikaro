import { useTranslations } from 'next-intl';
import { SectionCard } from '@/shared/components/ui/section-card';

// The "Cobrança automática" tab is a placeholder until the automatic-charge slice ships: a muted
// "Em breve" with no button and no endpoint (`summary.autoBilling` is always NONE / INACTIVE today).
export function AutoBillingComingSoon(): React.JSX.Element {
  const t = useTranslations('dashboard.billing.autoBilling');
  return (
    <SectionCard title={t('title')} size="compact">
      <p className="text-sm font-semibold text-gray-500" data-testid="billing-auto-soon">
        {t('soon')}
      </p>
      <p className="text-sm text-gray-600">{t('body')}</p>
    </SectionCard>
  );
}
