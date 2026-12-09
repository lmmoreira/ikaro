// The platform-owner tenant's slug (UC-127, UC-117): the tenant whose branded hotsite hosts the
// public `/ikaro-trial` pages and whose booking page is "Falar com a gente". A server-only runtime
// value, deliberately not `NEXT_PUBLIC_*`: the web container's env is runtime-only, and no client
// code needs it (the server pages and `proxy.ts` read it and hand results down).
//
// The one reader: `proxy.ts` (the rewrite), the `/ikaro-trial` pages and `getTalkToUsHref()` all go
// through here, so the trimming and the "unset means nothing" rule exist once.
export function getPlatformOwnerSlug(): string | null {
  const slug = process.env.PLATFORM_OWNER_TENANT_SLUG?.trim();
  return slug ? slug : null;
}
