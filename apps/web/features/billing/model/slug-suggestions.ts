// Client-generated alternatives for a slug that is taken or reserved (UC-127 A1): the typed slug plus
// a short suffix. The API returns no suggestions and the web never decides availability itself: each
// candidate is re-checked through the slug-availability call before it is offered, so a suggestion is
// only ever shown when the backend said it is free.

// The backend `SlugPolicy` bound (`SLUG_MAX_LENGTH`): a candidate longer than this would be refused,
// so the base is shortened to leave room for the suffix instead.
const SLUG_MAX_LENGTH = 30;
const SUFFIXES = ['-1', '-br', '-app'] as const;
const MAX_SUGGESTIONS = 3;

// The address proposed from the business name once the visitor leaves that field: accents dropped
// (`Lavação` → `lavacao`), every run of other characters one hyphen, cut to the backend bound. Only a
// proposal: the availability check judges it like any typed slug and the visitor can still edit it.
export function slugFromName(name: string): string {
  const collapsed = name
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-');
  // Every run is already one hyphen, so at most one remains at each edge (and at the cut).
  return collapsed.replace(/^-/, '').slice(0, SLUG_MAX_LENGTH).replace(/-$/, '');
}

function normalizeBase(typed: string): string {
  return typed
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]/g, '')
    .replaceAll(/-+/g, '-')
    .replace(/^-/, '');
}

export function suggestSlugs(typed: string): string[] {
  const base = normalizeBase(typed);
  if (!base) return [];
  return SUFFIXES.slice(0, MAX_SUGGESTIONS).map((suffix) => {
    const room = SLUG_MAX_LENGTH - suffix.length;
    return `${base.slice(0, room).replace(/-$/, '')}${suffix}`;
  });
}
