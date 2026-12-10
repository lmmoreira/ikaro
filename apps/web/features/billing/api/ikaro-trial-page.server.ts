import 'server-only';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { fetchManifest } from '@/features/platform/api.server';
import { resolveHotsiteDisplayName } from '@/features/platform/hotsite/page-model';
import { resolveSiteOrigin } from '@/features/platform/hotsite/site-origin';
import {
  buildIkaroTrialMetadata,
  isOwnerSlug,
  type IkaroTrialPage,
} from '../model/ikaro-trial-page';

// What every `/ikaro-trial` page needs from the server (UC-127): the owner-slug gate, the owner
// tenant's brand for the page header, and the page's metadata. Kept out of the `page.tsx` files so
// they stay thin, and so the gate exists once: every slug but the platform owner's is "not found",
// whether or not that tenant exists and whether or not the owner's hotsite is published.

export interface OwnerChrome {
  readonly brandName: string;
  // The owner tenant's hotsite home, where the brand name and "Voltar" lead.
  readonly homeHref: string;
}

export async function loadOwnerChrome(slug: string): Promise<OwnerChrome> {
  if (!isOwnerSlug(slug)) notFound();
  const manifest = await fetchManifest(slug);
  return { brandName: resolveHotsiteDisplayName(manifest), homeHref: `/${slug}` };
}

const META_KEY: Readonly<Record<IkaroTrialPage, string>> = {
  details: 'details',
  entrar: 'entrar',
  'conta-criada': 'contaCriada',
  'conta-nao-verificada': 'contaNaoVerificada',
  termos: 'termos',
  privacidade: 'privacidade',
};

// An empty object for a slug that is not the owner's: the page itself answers `notFound()`.
export async function ikaroTrialMetadata(page: IkaroTrialPage, slug: string): Promise<Metadata> {
  if (!isOwnerSlug(slug)) return {};
  const t = await getTranslations(`hotsite.ikaroTrial.meta.${META_KEY[page]}`);
  return buildIkaroTrialMetadata(page, {
    title: `${t('title')} — Ikaro`,
    description: page === 'details' ? t('description') : undefined,
    siteUrl: resolveSiteOrigin(),
  });
}
