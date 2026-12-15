import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Storage } from '@google-cloud/storage';
import {
  GenerateSignedUrlResult,
  GenerateWriteSignedUrlResult,
  IStorageService,
  StoredObjectState,
  WriteSignedUrlOptions,
} from '../../ports/storage.service.port';
import { CloudRunGcsV4Signer } from './cloud-run-gcs-v4-signer';
import { CloudRunGcsAuthClient } from './cloud-run-gcs-auth-client';

const SIGNED_URL_TTL_MS = 15 * 60 * 1000;
const GENERATION_MATCH_HEADER = 'x-goog-if-generation-match';

@Injectable()
export class GcsSignedUrlAdapter implements IStorageService, OnApplicationBootstrap {
  private readonly storage: Storage;
  private readonly bucketName: string;
  private readonly publicBucketName: string;
  private readonly publicBaseUrl: string;
  private readonly emulatorHost: string | undefined;
  private readonly cloudRunSigner: CloudRunGcsV4Signer | undefined;

  constructor(config: ConfigService) {
    this.emulatorHost = config.get<string>('GCS_EMULATOR_HOST');
    this.bucketName = config.get<string>('GCS_BUCKET_NAME') ?? 'ikaro-local';
    this.publicBucketName = config.get<string>('GCS_PUBLIC_BUCKET_NAME') ?? 'ikaro-local-public';
    this.publicBaseUrl =
      config.get<string>('GCS_PUBLIC_BASE_URL') ?? 'https://storage.googleapis.com';

    const storageOptions: Record<string, unknown> = {};
    if (this.emulatorHost) {
      storageOptions['apiEndpoint'] = this.emulatorHost;
      storageOptions['projectId'] = 'ikaro-local';
    }
    const keyFile = config.get<string>('GCS_KEY_FILE');
    if (keyFile) {
      storageOptions['keyFilename'] = keyFile;
    }

    const cloudRunAuthClient =
      !this.emulatorHost && !keyFile && process.env['K_SERVICE']
        ? new CloudRunGcsAuthClient()
        : undefined;
    if (cloudRunAuthClient) {
      storageOptions['authClient'] = cloudRunAuthClient;
      storageOptions['projectId'] = config.get<string>('GCP_PROJECT');
    }

    this.storage = new Storage(storageOptions);
    this.cloudRunSigner =
      !this.emulatorHost && !keyFile && process.env['K_SERVICE']
        ? new CloudRunGcsV4Signer()
        : undefined;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.emulatorHost) return;
    await this.ensureBucketExists(this.bucketName);
    await this.ensureBucketExists(this.publicBucketName);
  }

  private async ensureBucketExists(bucketName: string): Promise<void> {
    const bucket = this.storage.bucket(bucketName);
    const [exists] = await bucket.exists();
    if (!exists) {
      await this.storage.createBucket(bucketName);
    }
  }

  async generateWriteSignedUrl(
    storagePath: string,
    contentType: string,
    bucket: 'private' | 'public' = 'private',
    options: WriteSignedUrlOptions = {},
  ): Promise<GenerateWriteSignedUrlResult> {
    const requiredHeaders: Record<string, string> = { 'Content-Type': contentType };
    if (options.ifGenerationMatch !== undefined) {
      requiredHeaders[GENERATION_MATCH_HEADER] = options.ifGenerationMatch;
    }
    const signed = await this.signUrl(storagePath, bucket, {
      version: 'v4',
      action: 'write',
      contentType,
      extensionHeaders:
        options.ifGenerationMatch !== undefined
          ? { [GENERATION_MATCH_HEADER]: options.ifGenerationMatch }
          : undefined,
    });
    return { ...signed, requiredHeaders };
  }

  async createPlaceholder(
    storagePath: string,
    bucket: 'private' | 'public' = 'private',
  ): Promise<{ generation: string }> {
    const file = this.storage.bucket(this.bucketNameOf(bucket)).file(storagePath);
    // ifGenerationMatch 0 = create only if absent: a second reservation of the same path fails
    // instead of resetting the generation a first signed URL is bound to.
    await file.save('', { resumable: false, preconditionOpts: { ifGenerationMatch: 0 } });
    const [metadata] = await file.getMetadata();
    return { generation: String(metadata.generation) };
  }

  async getObjectState(
    storagePath: string,
    bucket: 'private' | 'public' = 'private',
  ): Promise<StoredObjectState | null> {
    const file = this.storage.bucket(this.bucketNameOf(bucket)).file(storagePath);
    try {
      const [metadata] = await file.getMetadata();
      return { generation: String(metadata.generation), size: Number(metadata.size ?? 0) };
    } catch (error) {
      if ((error as { code?: number }).code === 404) return null;
      throw error;
    }
  }

  private bucketNameOf(bucket: 'private' | 'public'): string {
    return bucket === 'public' ? this.publicBucketName : this.bucketName;
  }

  async generateReadSignedUrl(
    storagePath: string,
    bucket: 'private' | 'public' = 'private',
  ): Promise<GenerateSignedUrlResult> {
    return this.signUrl(storagePath, bucket, { version: 'v4', action: 'read' });
  }

  private async signUrl(
    storagePath: string,
    bucket: 'private' | 'public',
    config: {
      version: 'v4';
      action: 'read' | 'write';
      contentType?: string;
      extensionHeaders?: Record<string, string>;
    },
  ): Promise<GenerateSignedUrlResult> {
    const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_MS);
    const bucketName = bucket === 'public' ? this.publicBucketName : this.bucketName;

    if (this.cloudRunSigner) {
      const method = config.action === 'write' ? 'PUT' : 'GET';
      const signedUrl = await this.cloudRunSigner.getSignedUrl(
        bucketName,
        storagePath,
        method,
        expiresAt,
        config.contentType,
        config.extensionHeaders,
      );
      return { signedUrl, expiresAt };
    }

    const file = this.storage.bucket(bucketName).file(storagePath);

    const [signedUrl] = await file.getSignedUrl({ ...config, expires: expiresAt });

    return { signedUrl, expiresAt };
  }

  async exists(storagePath: string, bucket: 'private' | 'public' = 'private'): Promise<boolean> {
    const bucketName = bucket === 'public' ? this.publicBucketName : this.bucketName;
    const [fileExists] = await this.storage.bucket(bucketName).file(storagePath).exists();
    return fileExists;
  }

  getPublicUrl(storagePath: string): string {
    return `${this.publicBaseUrl}/${this.publicBucketName}/${storagePath}`;
  }

  async copy(
    sourcePath: string,
    destinationPath: string,
    destinationBucket: 'private' | 'public' = 'public',
    options: { sourceGeneration?: string } = {},
  ): Promise<void> {
    const destBucketName = destinationBucket === 'public' ? this.publicBucketName : this.bucketName;
    // A pinned source generation makes the copy fail when the object was deleted or replaced since
    // the caller looked at it (a purge that erased it, a second upload over it).
    const sourceBucket = this.storage.bucket(this.bucketName);
    const source =
      options.sourceGeneration === undefined
        ? sourceBucket.file(sourcePath)
        : sourceBucket.file(sourcePath, { generation: Number(options.sourceGeneration) });
    const destination = this.storage.bucket(destBucketName).file(destinationPath);
    await source.copy(destination);
  }

  async delete(storagePath: string, bucket: 'private' | 'public' = 'private'): Promise<void> {
    const bucketName = bucket === 'public' ? this.publicBucketName : this.bucketName;
    await this.storage.bucket(bucketName).file(storagePath).delete({ ignoreNotFound: true });
  }
}
