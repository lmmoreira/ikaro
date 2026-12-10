'use client';

import { useTranslations } from 'next-intl';
import type { PublicPricesOfferedResponse } from '@ikaro/types';
import { usePublicPrices } from '../../hooks/usePublicPrices';
import { SIGNUP_COUNTRY_CODE } from '../../model/trial-signup-form';
import { TrialActionRow, TrialButton, TrialPageFrame } from './TrialPageFrame';
import { TrialPriceTable } from './TrialPriceTable';

interface IkaroTrialDetailsProps {
  readonly brandName: string;
  readonly homeHref: string;
  // The server's first read of the prices; `null` when it failed, and the browser then fetches.
  readonly initialPrices: PublicPricesOfferedResponse | null;
}

// `/ikaro-trial` (UC-128, prototype `02`, `02c`, `02d`): the features and monthly prices, and the way
// into the signup. Starting a trial is possible in every state of the price table.
export function IkaroTrialDetails({
  brandName,
  homeHref,
  initialPrices,
}: IkaroTrialDetailsProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial');
  const prices = usePublicPrices(SIGNUP_COUNTRY_CODE, initialPrices);

  return (
    <TrialPageFrame brandName={brandName} homeHref={homeHref}>
      <p className="mb-2 text-[0.8125rem] opacity-70">{t('steps.details')}</p>
      <h1 className="mb-2 text-2xl font-bold">{t('details.title')}</h1>
      <p className="mb-6 leading-relaxed opacity-70">{t('details.intro')}</p>
      <TrialPriceTable state={prices} />
      <TrialActionRow>
        <TrialButton testId="trial-start" href="/ikaro-trial/signup">
          {t('details.start')}
        </TrialButton>
        <TrialButton testId="trial-back" variant="secondary" href={homeHref}>
          {t('details.back')}
        </TrialButton>
      </TrialActionRow>
      <p className="mt-3 text-center text-[0.8125rem] opacity-70">{t('details.noCard')}</p>
    </TrialPageFrame>
  );
}
