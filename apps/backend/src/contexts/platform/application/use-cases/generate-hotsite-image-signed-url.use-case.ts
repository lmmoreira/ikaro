import { Injectable } from '@nestjs/common';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantUploadService } from '../../../../shared/application/services/tenant-upload.service';
import { GenerateHotsiteImageSignedUrlDto } from '../dtos/generate-hotsite-image-signed-url.dto';

export type GenerateHotsiteImageSignedUrlUseCaseInput = GenerateHotsiteImageSignedUrlDto & {
  tenantId: string;
};

export interface GenerateHotsiteImageSignedUrlUseCaseResult {
  signedUrl: string;
  filePath: string;
  expiresAt: string;
  /** Headers the client must send on the PUT exactly as given (they are signed into the URL). */
  requiredHeaders: Record<string, string>;
}

@Injectable()
export class GenerateHotsiteImageSignedUrlUseCase {
  constructor(private readonly uploads: TenantUploadService) {}

  async execute(
    dto: GenerateHotsiteImageSignedUrlUseCaseInput,
  ): Promise<GenerateHotsiteImageSignedUrlUseCaseResult> {
    // Staged in the private bucket under tmp/ — not public/permanent until UpdateHotsiteContentUseCase
    // promotes it on save (see docs/API_CONTRACTS.md). Purpose is encoded into the tmp
    // path so promotion can rebuild the permanent tenants/<id>/hotsite/<purpose>/... path without
    // needing a second lookup.
    const filePath = `tmp/${dto.tenantId}/${dto.purpose}/${uuidv7()}/${dto.fileName}`;

    const { signedUrl, expiresAt, requiredHeaders } = await this.uploads.issueWriteUrl({
      tenantId: dto.tenantId,
      storagePath: filePath,
      contentType: dto.contentType,
      bucket: 'private',
    });

    return { signedUrl, filePath, expiresAt: expiresAt.toISOString(), requiredHeaders };
  }
}
