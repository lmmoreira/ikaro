// The resource picks of an availability request as one GET query param (`resourceSelections`): a
// comma-joined list of `<serviceId>:<requirementId>:<resourceId>`, the `serviceIds` convention (a
// repeated param would be serialized as `key[]=` by axios in the BFF). The web builds it and the
// BFF and backend parse it, so the grammar lives here once. Shape checks only (part count and the
// item cap): whether each id is a UUID is validation, `@ikaro/validation`'s job.

export const RESOURCE_SELECTION_QUERY_MAX_ITEMS = 100;

export interface ResourceSelectionQueryItem {
  readonly serviceId: string;
  readonly requirementId: string;
  readonly resourceId: string;
}

export function encodeResourceSelectionsQuery(
  items: readonly ResourceSelectionQueryItem[],
): string {
  return items
    .map(
      ({ serviceId, requirementId, resourceId }) => `${serviceId}:${requirementId}:${resourceId}`,
    )
    .join(',');
}

/** The items of an encoded list, or null when it is empty, too long or not made of three-part items. */
export function parseResourceSelectionsQuery(raw: string): ResourceSelectionQueryItem[] | null {
  const items = raw.split(',').map((item) => item.split(':'));
  if (items.length > RESOURCE_SELECTION_QUERY_MAX_ITEMS) return null;
  const parsed: ResourceSelectionQueryItem[] = [];
  for (const parts of items) {
    if (parts.length !== 3 || parts.some((part) => part === '')) return null;
    const [serviceId, requirementId, resourceId] = parts;
    parsed.push({ serviceId, requirementId, resourceId });
  }
  return parsed;
}
