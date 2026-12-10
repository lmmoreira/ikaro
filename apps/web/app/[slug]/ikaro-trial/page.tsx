import type { Metadata } from 'next';
import {
  ikaroTrialMetadata,
  loadOwnerChrome,
} from '@/features/billing/api/ikaro-trial-page.server';
import { fetchPublicPrices } from '@/features/billing/api/public-prices.server';
import { IkaroTrialDetails } from '@/features/billing/components/public/IkaroTrialDetails';
import { SIGNUP_COUNTRY_CODE } from '@/features/billing/model/trial-signup-form';

export const revalidate = 300;

interface IkaroTrialPageProps {
  readonly params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: IkaroTrialPageProps): Promise<Metadata> {
  const { slug } = await params;
  return ikaroTrialMetadata('details', slug);
}

// `/ikaro-trial` (UC-128), reached through the `proxy.ts` rewrite: the owner tenant's branded
// details page. Only the platform-owner slug serves it.
export default async function IkaroTrialPage({ params }: IkaroTrialPageProps) {
  const { slug } = await params;
  const chrome = await loadOwnerChrome(slug);
  const initialPrices = await fetchPublicPrices(SIGNUP_COUNTRY_CODE);

  return <IkaroTrialDetails {...chrome} initialPrices={initialPrices} />;
}
