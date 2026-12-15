import 'server-only';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import type { HotsiteManifestResponse, HotsiteSitemapEntryListResponse } from '@ikaro/types';
import {
  HOTSITE_PUBLISHED_SLUGS_CACHE_TAG,
  HOTSITE_REVALIDATE_SECONDS,
  hotsiteManifestCacheTag,
} from '@/features/platform/hotsite/revalidate';
import { withoutLinksToUnavailableSections } from '@/features/platform/hotsite/feature-availability';
import { bffPublicFetch } from '@/shared/lib/api/bff-server';
import { isTenantSuspendedResponse } from '@/shared/lib/api/errors';

// Single source of truth for the manifest URL — fetchManifest() (below) and
// resolveLocale() (shared/lib/i18n/resolve-locale.ts) both need it but apply different
// error-handling semantics (notFound()/throw vs. a soft locale fallback), so
// each wraps this response rather than duplicating the request independently.
// Server-only: next.revalidate/next.tags only mean anything for a server-rendered fetch, and
// notFound() only works from a Server Component/Route Handler. Client callers (HotsitePreview.tsx)
// use fetchManifestClient() in api.ts instead — that goes through bffClient/the same-origin
// gateway with no Next Data Cache options, since browser requests don't participate in it anyway.
export async function fetchManifestResponse(slug: string): Promise<Response> {
  const isDev = process.env.NODE_ENV === 'development';
  return bffPublicFetch(`/public/platform/manifest/${slug}`, {
    next: {
      revalidate: isDev ? 0 : HOTSITE_REVALIDATE_SECONDS,
      tags: [hotsiteManifestCacheTag(slug)],
    },
  });
}

// Memoized per request (React cache()) — app/[slug]/layout.tsx and app/[slug]/page.tsx (plus
// their own generateMetadata()) each call this independently for the same slug within a single
// request. fetchManifestResponse() disables the Next.js Data Cache in dev (revalidate: 0), so
// without this, every one of those call sites fired its own real, un-deduplicated network
// round-trip — occasionally racing each other and intermittently returning 404 under CI's next dev
// (confirmed via a Playwright trace: the customer /my-account routes, which share this same
// [slug] layout, intermittently rendered the global tenant-not-found page mid-flow — M18-S03 fix).
export const fetchManifest = cache(async (slug: string): Promise<HotsiteManifestResponse> => {
  const res = await fetchManifestResponse(slug);

  if (res.status === 404 || (await isTenantSuspendedResponse(res))) notFound();
  if (!res.ok) throw new Error(`Failed to fetch manifest for slug "${slug}"`);

  return withoutLinksToUnavailableSections((await res.json()) as HotsiteManifestResponse);
});

export async function fetchPublishedHotsiteSlugs(): Promise<HotsiteSitemapEntryListResponse> {
  const isDev = process.env.NODE_ENV === 'development';
  const res = await bffPublicFetch('/public/platform/published-hotsites', {
    next: {
      revalidate: isDev ? 0 : HOTSITE_REVALIDATE_SECONDS,
      tags: [HOTSITE_PUBLISHED_SLUGS_CACHE_TAG],
    },
  });

  if (!res.ok) throw new Error('Failed to fetch published hotsites');

  return res.json() as Promise<HotsiteSitemapEntryListResponse>;
}
