// "Falar com a gente" opens the platform-owner tenant's hotsite booking page (UC-117). The slug is a
// server-only value (S33 introduces the web env that holds it), so the *server* page calls this and
// hands the result down: a client component cannot read it. Without a slug the link is hidden, never
// a broken one.
export function getTalkToUsHref(ownerSlug?: string): string | null {
  const slug = ownerSlug?.trim();
  return slug ? `/${slug}/booking` : null;
}
