import { assertStoragePrefix } from '../../shared/domain/assert-storage-prefix';
import {
  DeletePrefixResult,
  GenerateSignedUrlResult,
  IStorageService,
} from '../../shared/ports/storage.service.port';

type StorageBucket = 'private' | 'public';

export class InMemoryStorageService implements IStorageService {
  readonly uploadedPaths: string[] = [];
  readonly readSignedPaths: string[] = [];
  readonly copiedPaths: Array<{
    sourcePath: string;
    destinationPath: string;
    destinationBucket: 'private' | 'public';
  }> = [];
  readonly deletedPaths: string[] = [];
  readonly existenceChecks: string[] = [];
  /** Every `deletePrefix` call as received, so a spec can pin the prefixes a use case sends. */
  readonly deletePrefixCalls: Array<{
    prefix: string;
    bucket: StorageBucket;
    maxObjects: number;
  }> = [];
  private readonly existingPaths = new Set<string>();
  private readonly bucketPaths: Record<StorageBucket, Set<string>> = {
    private: new Set<string>(),
    public: new Set<string>(),
  };

  async generateWriteSignedUrl(
    storagePath: string,
    contentType: string,
    bucket: 'private' | 'public' = 'private',
  ): Promise<GenerateSignedUrlResult> {
    this.uploadedPaths.push(storagePath);
    const bucketName = bucket === 'public' ? 'ikaro-local-public' : 'bucket';
    return {
      signedUrl: `http://fake-gcs/${bucketName}/${storagePath}?sig=test&contentType=${encodeURIComponent(contentType)}`,
      expiresAt: new Date('2099-01-01T00:00:00Z'),
    };
  }

  async generateReadSignedUrl(
    storagePath: string,
    bucket: 'private' | 'public' = 'private',
  ): Promise<GenerateSignedUrlResult> {
    this.readSignedPaths.push(storagePath);
    const bucketName = bucket === 'public' ? 'ikaro-local-public' : 'bucket';
    return {
      signedUrl: `http://fake-gcs/${bucketName}/${storagePath}?sig=test&op=read`,
      expiresAt: new Date('2099-01-01T00:00:00Z'),
    };
  }

  async exists(storagePath: string, _bucket: 'private' | 'public' = 'private'): Promise<boolean> {
    this.existenceChecks.push(storagePath);
    return this.existingPaths.has(storagePath);
  }

  getPublicUrl(storagePath: string): string {
    return `http://fake-public-gcs/ikaro-local-public/${storagePath}`;
  }

  async copy(
    sourcePath: string,
    destinationPath: string,
    destinationBucket: 'private' | 'public' = 'public',
  ): Promise<void> {
    this.copiedPaths.push({ sourcePath, destinationPath, destinationBucket });
    this.existingPaths.add(destinationPath);
    this.bucketPaths[destinationBucket].add(destinationPath);
  }

  async delete(storagePath: string, bucket: 'private' | 'public' = 'private'): Promise<void> {
    this.deletedPaths.push(storagePath);
    this.existingPaths.delete(storagePath);
    this.bucketPaths[bucket].delete(storagePath);
  }

  markAsUploaded(storagePath: string, bucket: StorageBucket = 'private'): void {
    this.existingPaths.add(storagePath);
    this.bucketPaths[bucket].add(storagePath);
  }

  /** The paths still stored in one bucket, sorted. */
  objectsIn(bucket: StorageBucket): string[] {
    return [...this.bucketPaths[bucket]].sort((first, second) => first.localeCompare(second));
  }

  async deletePrefix(
    prefix: string,
    bucket: StorageBucket,
    maxObjects: number,
  ): Promise<DeletePrefixResult> {
    assertStoragePrefix(prefix);
    if (!Number.isInteger(maxObjects) || maxObjects < 1) {
      throw new RangeError('deletePrefix needs a positive whole maxObjects');
    }
    this.deletePrefixCalls.push({ prefix, bucket, maxObjects });
    const matching = this.objectsIn(bucket)
      .filter((path) => path.startsWith(prefix))
      .slice(0, maxObjects);
    for (const path of matching) {
      this.bucketPaths[bucket].delete(path);
      // `exists()` is bucket-blind: the path stays existing while the other bucket still holds it.
      if (!this.bucketPaths.private.has(path) && !this.bucketPaths.public.has(path)) {
        this.existingPaths.delete(path);
      }
    }
    return { listed: matching.length, deleted: matching.length };
  }
}
