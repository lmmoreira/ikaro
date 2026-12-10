import type { Metadata } from 'next';
import {
  ikaroTrialMetadata,
  loadOwnerChrome,
} from '@/features/billing/api/ikaro-trial-page.server';
import { TrialEntryFlow } from '@/features/billing/components/public/TrialEntryFlow';
import { getTalkToUsHref } from '@/features/billing/utils/talk-to-us';

interface IkaroTrialSignupPageProps {
  readonly params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: IkaroTrialSignupPageProps): Promise<Metadata> {
  const { slug } = await params;
  return ikaroTrialMetadata('signup', slug);
}

// `/ikaro-trial/signup` (UC-127): the Google step, or the signup form once the visitor has a session.
export default async function IkaroTrialSignupPage({ params }: IkaroTrialSignupPageProps) {
  const { slug } = await params;
  const chrome = await loadOwnerChrome(slug);

  return <TrialEntryFlow {...chrome} talkToUsHref={getTalkToUsHref()} />;
}
