export const STORAGE_SERVICE = Symbol('IStorageService');

export interface GenerateSignedUrlResult {
  signedUrl: string;
  expiresAt: Date;
}

/** What one bounded `deletePrefix` call found and removed. */
export interface DeletePrefixResult {
  readonly listed: number;
  readonly deleted: number;
}

export interface IStorageService {
  /**
   * `bucket` decides the signed URL's destination — it's cryptographically bound to a
   * specific bucket+path and cannot be redirected later. Defaults to the private bucket;
   * pass `'public'` for assets that must resolve via `getPublicUrl()` (e.g. hotsite images).
   * `contentType` is bound into the signature — must match the `Content-Type` header the
   * client uses on the actual upload, or GCS rejects the request.
   */
  generateWriteSignedUrl(
    storagePath: string,
    contentType: string,
    bucket?: 'private' | 'public',
  ): Promise<GenerateSignedUrlResult>;
  /** `bucket` defaults to private — pass `'public'` for assets that must resolve via `getPublicUrl()`. */
  generateReadSignedUrl(
    storagePath: string,
    bucket?: 'private' | 'public',
  ): Promise<GenerateSignedUrlResult>;
  /** `bucket` defaults to private — pass `'public'` to check the hotsite public bucket. */
  exists(storagePath: string, bucket?: 'private' | 'public'): Promise<boolean>;
  /** Pure string template against the public bucket — no GCS API round-trip, no expiry. */
  getPublicUrl(storagePath: string): string;
  /**
   * Copies an object. Source is always read from the private bucket (that's where `tmp/`
   * staging lives). `destinationBucket` defaults to `'public'` (unchanged existing behavior
   * for `FeatureBookingPhotoUseCase`) — pass `'private'` for a same-bucket promotion like
   * booking attachments.
   */
  copy(
    sourcePath: string,
    destinationPath: string,
    destinationBucket?: 'private' | 'public',
  ): Promise<void>;
  /** `bucket` defaults to private — pass `'public'` to delete from the hotsite public bucket. */
  delete(storagePath: string, bucket?: 'private' | 'public'): Promise<void>;
  /**
   * Deletes at most `maxObjects` objects under `prefix`. `listed` is how many objects the call found
   * and `deleted` how many of them this call removed: an object that vanished between the listing
   * and the delete (a lifecycle rule, a concurrent delete) is listed but not deleted, so `deleted`
   * never overstates. `listed: 0` means nothing is left under the prefix (a missing prefix
   * included), so a caller drains a prefix by calling until `listed` is `0`. Bounded on purpose: the
   * tenant purge checks its time budget and renews its lease between calls. The prefix must end in
   * `/` and sit inside a top-level folder (`tenants/<id>/`, never `tenants/`): anything else throws
   * `InvalidStoragePrefixError` (`assertStoragePrefix`). `bucket` has no default: a bulk delete
   * names its bucket.
   */
  deletePrefix(
    prefix: string,
    bucket: 'private' | 'public',
    maxObjects: number,
  ): Promise<DeletePrefixResult>;
}
