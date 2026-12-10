import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  ikaroTrialMetadata,
  loadOwnerChrome,
} from '@/features/billing/api/ikaro-trial-page.server';
import { LegalTextPage } from '@/features/billing/components/public/LegalTextPage';
import { findLegalText, LEGAL_LOCALE } from '@/features/billing/legal/terms-texts';
import { parseVersionParam } from '@/features/billing/model/ikaro-trial-page';

interface IkaroTrialTermsPageProps {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ v?: string | string[] }>;
}

export async function generateMetadata({ params }: IkaroTrialTermsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return ikaroTrialMetadata('terms', slug);
}

// `/ikaro-trial/terms?v=<version>` (UC-127 A5): the hosted Terms of Use for the version the signup
// showed, or the current one. An unknown version is "not found", never another version's text.
export default async function IkaroTrialTermsPage({
  params,
  searchParams,
}: IkaroTrialTermsPageProps) {
  const { slug } = await params;
  const { v } = await searchParams;
  const chrome = await loadOwnerChrome(slug);
  const text = findLegalText('terms', LEGAL_LOCALE, parseVersionParam(v));
  if (!text) notFound();

  return <LegalTextPage {...chrome} text={text} />;
}
