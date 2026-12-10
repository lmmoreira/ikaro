import { useTranslations } from 'next-intl';
import type { BillingTab } from '../model/billing-tabs';

// The two tabs with a long name have a short one at 480px and below ("Dados", "Automática"). The
// short label is `aria-hidden`, so the accessible name is always the full one.
const SHORT_LABEL_KEY = { details: 'detailsShort', automatic: 'automaticShort' } as const;

function DirtyDot(): React.JSX.Element {
  const t = useTranslations('dashboard.billing.tabs');
  return (
    <>
      <span
        aria-hidden="true"
        className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-500"
        data-testid="billing-tab-dirty-dot"
      />
      <span className="sr-only">{t('dirty')}</span>
    </>
  );
}

// The label of a tab trigger. `dirty` is the amber dot of a tab with unsaved changes.
export function BillingTabLabel({
  tab,
  dirty,
}: Readonly<{ tab: BillingTab; dirty: boolean }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.tabs');
  const shortKey = tab === 'details' || tab === 'automatic' ? SHORT_LABEL_KEY[tab] : null;
  return (
    <>
      <span className={shortKey ? 'max-[480px]:hidden' : undefined}>{t(tab)}</span>
      {shortKey && (
        <span aria-hidden="true" className="hidden max-[480px]:inline">
          {t(shortKey)}
        </span>
      )}
      {dirty && <DirtyDot />}
    </>
  );
}
