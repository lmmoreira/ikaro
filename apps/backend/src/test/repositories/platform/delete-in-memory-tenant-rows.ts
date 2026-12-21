/** Removes up to `limit` rows of one tenant from an in-memory store and returns how many went. */
export function deleteTenantRowsFromStore<T extends { readonly tenantId: string }>(
  store: Map<string, T>,
  tenantId: string,
  limit: number,
): number {
  const keys = [...store.entries()]
    .filter(([, row]) => row.tenantId === tenantId)
    .slice(0, limit)
    .map(([key]) => key);
  for (const key of keys) store.delete(key);
  return keys.length;
}
