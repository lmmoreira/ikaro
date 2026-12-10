import type { Metadata } from 'next';
import {
  ikaroTrialMetadata,
  loadOwnerChrome,
} from '@/features/billing/api/ikaro-trial-page.server';
import { AccountCreatedPage } from '@/features/billing/components/public/AccountCreatedPage';
import { parseTenantParam } from '@/features/billing/model/ikaro-trial-page';
import { getTalkToUsHref } from '@/features/billing/utils/talk-to-us';

interface IkaroTrialAccountCreatedPageProps {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ tenant?: string | string[] }>;
}

export async function generateMetadata({
  params,
}: IkaroTrialAccountCreatedPageProps): Promise<Metadata> {
  const { slug } = await params;
  return ikaroTrialMetadata('account-created', slug);
}

// `/ikaro-trial/account-created?tenant=<slug>` (UC-127): the signup `nextPath` plus the new tenant's
// public slug, which the page uses for the one-click sign-in once the first manager exists.
export default async function IkaroTrialAccountCreatedPage({
  params,
  searchParams,
}: IkaroTrialAccountCreatedPageProps) {
  const { slug } = await params;
  const { tenant } = await searchParams;
  const chrome = await loadOwnerChrome(slug);

  return (
    <AccountCreatedPage
      {...chrome}
      tenantSlug={parseTenantParam(tenant)}
      talkToUsHref={getTalkToUsHref()}
    />
  );
}
