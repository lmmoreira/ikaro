import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  ikaroTrialMetadata,
  loadOwnerChrome,
} from '@/features/billing/api/ikaro-trial-page.server';
import { LegalTextPage } from '@/features/billing/components/public/LegalTextPage';
import { findLegalText, LEGAL_LOCALE } from '@/features/billing/legal/terms-texts';
import { parseVersionParam } from '@/features/billing/model/ikaro-trial-page';

interface IkaroTrialPrivacyPageProps {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ v?: string | string[] }>;
}

export async function generateMetadata({ params }: IkaroTrialPrivacyPageProps): Promise<Metadata> {
  const { slug } = await params;
  return ikaroTrialMetadata('privacy', slug);
}

// `/ikaro-trial/privacy?v=<version>` (UC-127 A5): the hosted Privacy Policy, resolved like the
// Terms.
export default async function IkaroTrialPrivacyPage({
  params,
  searchParams,
}: IkaroTrialPrivacyPageProps) {
  const { slug } = await params;
  const { v } = await searchParams;
  const chrome = await loadOwnerChrome(slug);
  const text = findLegalText('privacy', LEGAL_LOCALE, parseVersionParam(v));
  if (!text) notFound();

  return <LegalTextPage {...chrome} text={text} />;
}
