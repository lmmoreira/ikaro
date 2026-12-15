export const STORAGE_SERVICE = Symbol('IStorageService');

export interface GenerateSignedUrlResult {
  signedUrl: string;
  expiresAt: Date;
}

export interface GenerateWriteSignedUrlResult extends GenerateSignedUrlResult {
  /**
   * Headers the client must send on the PUT, exactly as given: they are signed into the URL, so a
   * request that omits or changes one is refused by storage. Always carries `Content-Type`; carries
   * `x-goog-if-generation-match` when the URL was bound to an object generation (M27-S03c).
   */
  requiredHeaders: Record<string, string>;
}

export interface WriteSignedUrlOptions {
  /**
   * Binds the PUT to this exact object generation (`x-goog-if-generation-match`): storage refuses
   * it once the object is deleted or replaced, so a purge that deletes the object also kills every
   * URL issued for it. Never `'0'`: generation zero means "create if absent", which a deletion
   * would reopen (M27-S03c).
   */
  ifGenerationMatch?: string;
}

export interface StoredObjectState {
  /** The object's current generation, as a string (it exceeds the safe integer range). */
  generation: string;
  size: number;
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
    options?: WriteSignedUrlOptions,
  ): Promise<GenerateWriteSignedUrlResult>;
  /**
   * Creates an EMPTY object at `storagePath` and returns its generation. It never overwrites
   * (`ifGenerationMatch: 0` on the create), so a second reservation of the same path fails. The
   * placeholder is what a generation-bound signed PUT is bound to (M27-S03c).
   */
  createPlaceholder(
    storagePath: string,
    bucket?: 'private' | 'public',
  ): Promise<{ generation: string }>;
  /** The object's generation and size, or `null` when it does not exist. */
  getObjectState(
    storagePath: string,
    bucket?: 'private' | 'public',
  ): Promise<StoredObjectState | null>;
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
    options?: { sourceGeneration?: string },
  ): Promise<void>;
  /** `bucket` defaults to private — pass `'public'` to delete from the hotsite public bucket. */
  delete(storagePath: string, bucket?: 'private' | 'public'): Promise<void>;
}
