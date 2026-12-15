import {
  GenerateSignedUrlResult,
  GenerateWriteSignedUrlResult,
  IStorageService,
  StoredObjectState,
  WriteSignedUrlOptions,
} from '../../shared/ports/storage.service.port';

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
  readonly writeSignedOptions: Array<{ storagePath: string } & WriteSignedUrlOptions> = [];
  readonly placeholders: string[] = [];
  // Set to make createPlaceholder() throw, like a storage outage between reservation and signing.
  placeholderError: Error | null = null;
  private nextGeneration = 1000;
  private readonly existingPaths = new Set<string>();
  private readonly objects = new Map<string, StoredObjectState>();

  async generateWriteSignedUrl(
    storagePath: string,
    contentType: string,
    bucket: 'private' | 'public' = 'private',
    options: WriteSignedUrlOptions = {},
  ): Promise<GenerateWriteSignedUrlResult> {
    this.uploadedPaths.push(storagePath);
    this.writeSignedOptions.push({ storagePath, ...options });
    const bucketName = bucket === 'public' ? 'ikaro-local-public' : 'bucket';
    return {
      signedUrl: `http://fake-gcs/${bucketName}/${storagePath}?sig=test&contentType=${encodeURIComponent(contentType)}`,
      expiresAt: new Date('2099-01-01T00:00:00Z'),
      requiredHeaders: {
        'Content-Type': contentType,
        ...(options.ifGenerationMatch !== undefined
          ? { 'x-goog-if-generation-match': options.ifGenerationMatch }
          : {}),
      },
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

  async createPlaceholder(
    storagePath: string,
    _bucket: 'private' | 'public' = 'private',
  ): Promise<{ generation: string }> {
    if (this.placeholderError) throw this.placeholderError;
    if (this.objects.has(storagePath)) throw new Error(`Object already exists: ${storagePath}`);
    const generation = String(this.nextGeneration++);
    this.objects.set(storagePath, { generation, size: 0 });
    this.existingPaths.add(storagePath);
    this.placeholders.push(storagePath);
    return { generation };
  }

  async getObjectState(
    storagePath: string,
    _bucket: 'private' | 'public' = 'private',
  ): Promise<StoredObjectState | null> {
    return this.objects.get(storagePath) ?? null;
  }

  // The client PUT that follows a signed URL: a new generation with content, like storage does.
  simulateClientUpload(storagePath: string, size = 10): string {
    const generation = String(this.nextGeneration++);
    this.objects.set(storagePath, { generation, size });
    this.existingPaths.add(storagePath);
    return generation;
  }

  // What a purge does to the object: later generation-bound PUTs and copies fail.
  simulateObjectDeleted(storagePath: string): void {
    this.objects.delete(storagePath);
    this.existingPaths.delete(storagePath);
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
    options: { sourceGeneration?: string } = {},
  ): Promise<void> {
    const source = this.objects.get(sourcePath);
    if (
      options.sourceGeneration !== undefined &&
      (!source || source.generation !== options.sourceGeneration)
    ) {
      throw new Error(`Source generation mismatch: ${sourcePath}`);
    }
    this.copiedPaths.push({ sourcePath, destinationPath, destinationBucket });
    this.existingPaths.add(destinationPath);
  }

  async delete(storagePath: string, _bucket: 'private' | 'public' = 'private'): Promise<void> {
    this.deletedPaths.push(storagePath);
    this.existingPaths.delete(storagePath);
  }

  /** Seeds an uploaded object and returns the generation a promotion must pin its copy to. */
  markAsUploaded(storagePath: string): string {
    const generation = String(this.nextGeneration++);
    this.existingPaths.add(storagePath);
    this.objects.set(storagePath, { generation, size: 10 });
    return generation;
  }
}
