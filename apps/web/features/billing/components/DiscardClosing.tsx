import { useTranslations } from 'next-intl';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import { getPublicEnv } from '@/shared/lib/runtime-env/public-env';
import { useBillingFormatters } from '../hooks/useBillingFormatters';
import { renderConfirmStrong } from './ConfirmBlock';

export interface DiscardClosingState {
  // The earliest instant the daily sweep can erase the tenant, from the `200` itself.
  readonly purgeAt: string;
  // The subscription's own currency and zone, read from the summary the page opened with.
  readonly currency: string;
  readonly timezone: string;
}

interface DiscardClosingProps extends DiscardClosingState {
  readonly tenantName: string;
  readonly tenantSlug: string;
}

// "Descartando…" (prototype 10f): the closing message after the `200`, built from the response alone.
// The page never reads the summary again: the tenant is already suspended and the billing page shows
// the suspended state with the erase date when it is opened. The only way on is to sign out.
export function DiscardClosing({
  purgeAt,
  currency,
  timezone,
  tenantName,
  tenantSlug,
}: Readonly<DiscardClosingProps>): React.JSX.Element {
  const t = useTranslations('dashboard.billing.discard.closing');
  const f = useBillingFormatters(currency, timezone);
  const logoutUrl = `${getPublicEnv('NEXT_PUBLIC_BFF_URL')}/auth/logout?tenantSlug=${tenantSlug}`;
  const values = {
    strong: renderConfirmStrong,
    name: tenantName,
    slug: tenantSlug,
    date: f.instant(purgeAt),
  };
  return (
    <Card data-testid="discard-closing">
      <CardContent className="space-y-3 p-5 lg:p-6">
        <h2 className="text-sm font-semibold text-gray-900">{t('title')}</h2>
        <p className="text-sm leading-6 text-gray-700" data-testid="discard-closing-when">
          {t.rich(tenantName === '' ? 'whenAnonymous' : 'when', values)}
        </p>
        <p className="text-sm leading-6 text-gray-700">{t.rich('blocked', values)}</p>
        <p className="text-sm leading-6 text-gray-700" data-testid="discard-closing-undo">
          {t('undo')}
        </p>
        <p className="text-sm leading-6 text-gray-700">{t('residual')}</p>
        <Button asChild variant="outline">
          <a href={logoutUrl} data-testid="discard-sign-out">
            {t('signOut')}
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}
