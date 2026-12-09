import type { Metadata } from 'next';
import { getPlatformOwnerSlug } from '@/shared/lib/runtime-env/platform-owner-slug';

// The public `/ikaro-trial` pages (UC-127, UC-128): the owner-slug gate and each page's metadata. The
// pages live under `app/[slug]/ikaro-trial/**`, which exists for every tenant slug, so a page serves
// only the platform-owner tenant and any other slug is "not found".

// Compares the route's slug with `PLATFORM_OWNER_TENANT_SLUG`. It reads no manifest, so whether the
// owner's hotsite is published never matters: the pages are independent of `isPublished`. With the
// variable unset nothing is the owner, so the whole tree answers not found.
export function isOwnerSlug(slug: string): boolean {
  const owner = getPlatformOwnerSlug();
  return owner !== null && slug === owner;
}

export type IkaroTrialPage =
  'details' | 'entrar' | 'conta-criada' | 'conta-nao-verificada' | 'termos' | 'privacidade';

export interface IkaroTrialMetadataText {
  readonly title: string;
  readonly description?: string;
  // The site origin without a trailing slash (`resolveSiteOrigin()`).
  readonly siteUrl: string;
}

// The details page is the one indexable page, and its canonical is `/ikaro-trial`: the rewrite serves
// the same content at `/<owner>/ikaro-trial`, which must not count as a duplicate. Every other page
// (the sign-in step, the account-created page, the unverified-account notice and the legal texts) is
// `noindex, nofollow`, as the lead-form page is.
export function buildIkaroTrialMetadata(
  page: IkaroTrialPage,
  { title, description, siteUrl }: IkaroTrialMetadataText,
): Metadata {
  if (page !== 'details') {
    return { title, robots: { index: false, follow: false } };
  }
  const url = `${siteUrl}/ikaro-trial`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: 'Ikaro', type: 'website' },
  };
}

type SearchParam = string | string[] | undefined;

function firstOf(value: SearchParam): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

// A tenant slug as the backend's slug policy writes it (3 to 30 lowercase letters, digits and single
// hyphens, none at the ends). The `?tenant=` of the account-created page ends up in a sign-in link, so
// anything that is not shaped like a slug is dropped rather than carried along.
const TENANT_PARAM = /^(?!-)(?!.*--)[a-z0-9-]{3,30}(?<!-)$/;

export function parseTenantParam(value: SearchParam): string | undefined {
  const candidate = firstOf(value);
  return candidate && TENANT_PARAM.test(candidate) ? candidate : undefined;
}

// The `?v=` of a legal page: the version asked for, or `undefined` for "the current one". An empty or
// unknown value is passed through and resolves to "not found".
export function parseVersionParam(value: SearchParam): string | undefined {
  return firstOf(value);
}
