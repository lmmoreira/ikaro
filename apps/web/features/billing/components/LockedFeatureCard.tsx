'use client';

import { Lock } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { FeatureKey } from '@ikaro/types';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';

interface LockedFeatureCardProps {
  readonly feature: FeatureKey;
  // `page`: the whole route is locked (`03b`). `section`: one section of a page is locked and the
  // rest stays editable (`03`, the Chatbot section of Configurações).
  readonly variant: 'page' | 'section';
  // The buy actions are for a manager only: `/dashboard/billing` is a manager route, so a staff
  // member would get a dead link and keeps the plain locked notice.
  readonly canBuy: boolean;
  // "Falar com a gente" hides alone when there is no destination (the other two stay).
  readonly talkToUsHref: string | null;
}

function BuyActions({
  talkToUsHref,
}: Readonly<{ talkToUsHref: string | null }>): React.JSX.Element {
  const t = useTranslations('dashboard.billing');
  return (
    <div className="mt-4 flex flex-wrap gap-2" data-testid="locked-feature-actions">
      <Button asChild>
        <Link href="/dashboard/billing?tab=plano" data-testid="locked-feature-buy">
          {t('locked.actions.buy')}
        </Link>
      </Button>
      <Button asChild variant="outline">
        <Link href="/dashboard/billing" data-testid="locked-feature-subscription">
          {t('locked.actions.subscription')}
        </Link>
      </Button>
      {talkToUsHref !== null && (
        <Button asChild variant="outline">
          <Link href={talkToUsHref} data-testid="locked-feature-talk">
            {t('actions.talkToUs')}
          </Link>
        </Button>
      )}
    </div>
  );
}

// The "Recurso não contratado" card (UC-125, prototypes `03` / `03b`): what the feature is, that the
// saved settings are kept, and, for a manager, the three ways forward (M26-S30): buy it on the Plano
// tab, see the subscription, or talk to us. The card is presentational: the caller decides `canBuy`.
export function LockedFeatureCard({
  feature,
  variant,
  canBuy,
  talkToUsHref,
}: LockedFeatureCardProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.locked');
  const isPage = variant === 'page';

  return (
    <Card className="p-6" data-testid="locked-feature-card" data-feature={feature}>
      <div className="flex flex-wrap items-start gap-4">
        <div
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600"
          aria-hidden="true"
        >
          <Lock className="h-5 w-5" />
        </div>
        <div className="min-w-56 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-gray-900">
              {isPage ? t('directUrl.title') : t('title')}
            </h2>
            <Badge variant="neutral">{t('badge')}</Badge>
          </div>
          <p className="mb-3 text-[0.9375rem] leading-relaxed text-gray-900">
            {t(`features.${feature}.description`)}
          </p>
          <p className="mb-4 text-sm leading-normal text-gray-600">{t('deferredStart')}</p>
          <div
            className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm leading-normal text-green-800"
            data-testid="locked-feature-kept"
          >
            {isPage ? t('directUrl.body') : t('settingsKept')}
          </div>
          {canBuy && <BuyActions talkToUsHref={talkToUsHref} />}
        </div>
      </div>
    </Card>
  );
}
