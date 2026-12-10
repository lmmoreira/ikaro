import type { Metadata } from 'next';
import {
  ikaroTrialMetadata,
  loadOwnerChrome,
} from '@/features/billing/api/ikaro-trial-page.server';
import { GoogleAccountUnverifiedNotice } from '@/features/billing/components/public/GoogleAccountUnverifiedNotice';

interface IkaroTrialAccountUnverifiedPageProps {
  readonly params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: IkaroTrialAccountUnverifiedPageProps): Promise<Metadata> {
  const { slug } = await params;
  return ikaroTrialMetadata('account-unverified', slug);
}

// `/ikaro-trial/account-unverified`: where the signup OAuth callback redirects a Google account
// whose email is not verified.
export default async function IkaroTrialAccountUnverifiedPage({
  params,
}: IkaroTrialAccountUnverifiedPageProps) {
  const { slug } = await params;
  const chrome = await loadOwnerChrome(slug);

  return <GoogleAccountUnverifiedNotice {...chrome} />;
}
