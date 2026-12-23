import { InvalidStoragePrefixError } from './invalid-storage-prefix.error';

/**
 * The guard in front of every bulk delete by prefix (`IStorageService.deletePrefix`): the prefix
 * must end in `/` (so `tenants/<id>` can never match `tenants/<id>0…`) and name at least a folder
 * inside a top-level folder (`tenants/<id>/`, never `tenants/`), so a bug can never turn into
 * "delete the bucket" or "delete every tenant".
 */
export function assertStoragePrefix(prefix: string): void {
  const segments = prefix.split('/');
  // `a/b/` splits into ['a', 'b', '']: the last entry is the empty one after the trailing slash.
  const isFolderPath = segments.length >= 3 && segments.at(-1) === '';
  if (!isFolderPath || segments.slice(0, -1).some((segment) => segment === '')) {
    throw new InvalidStoragePrefixError(prefix);
  }
}
