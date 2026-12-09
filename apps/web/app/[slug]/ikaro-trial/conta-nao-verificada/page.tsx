import type { Metadata } from 'next';
import {
  ikaroTrialMetadata,
  loadOwnerChrome,
} from '@/features/billing/api/ikaro-trial-page.server';
import { GoogleAccountUnverifiedNotice } from '@/features/billing/components/public/GoogleAccountUnverifiedNotice';

interface ContaNaoVerificadaPageProps {
  readonly params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ContaNaoVerificadaPageProps): Promise<Metadata> {
  const { slug } = await params;
  return ikaroTrialMetadata('conta-nao-verificada', slug);
}

// `/ikaro-trial/conta-nao-verificada`: where the signup OAuth callback redirects a Google account
// whose email is not verified.
export default async function ContaNaoVerificadaPage({ params }: ContaNaoVerificadaPageProps) {
  const { slug } = await params;
  const chrome = await loadOwnerChrome(slug);

  return <GoogleAccountUnverifiedNotice {...chrome} />;
}
