import { getPlatformOwnerSlug } from '@/shared/lib/runtime-env/platform-owner-slug';

// "Falar com a gente" opens the platform-owner tenant's hotsite booking page (UC-117). The slug is a
// server-only value (`PLATFORM_OWNER_TENANT_SLUG`), so the *server* page calls this and hands the
// result down: a client component cannot read it. Without a slug the link is hidden, never a broken
// one. An explicit argument wins over the environment (a caller that already holds the slug).
export function getTalkToUsHref(
  ownerSlug: string | null | undefined = getPlatformOwnerSlug(),
): string | null {
  const slug = ownerSlug?.trim();
  return slug ? `/${slug}/booking` : null;
}
