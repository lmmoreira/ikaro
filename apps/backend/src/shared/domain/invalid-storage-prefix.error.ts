/**
 * A bulk storage operation was asked to act on a prefix that could reach beyond one tenant's
 * objects: empty, not ending in `/`, or a single top-level folder. A bug guard, never a user
 * error, so it has no HTTP code and no transport mapper.
 */
export class InvalidStoragePrefixError extends Error {
  constructor(readonly prefix: string) {
    super(`Refusing a bulk storage operation on prefix "${prefix}"`);
    this.name = 'InvalidStoragePrefixError';
    Object.setPrototypeOf(this, new.target.prototype); // required — instanceof fails without this
  }
}
