import { Injectable } from '@nestjs/common';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantUploadService } from '../../../../shared/application/services/tenant-upload.service';
import { GenerateAttachmentSignedUrlDto } from '../dtos/generate-attachment-signed-url.dto';

export type GenerateAttachmentSignedUrlUseCaseInput = GenerateAttachmentSignedUrlDto & {
  tenantId: string;
};

export interface GenerateAttachmentSignedUrlUseCaseResult {
  signedUrl: string;
  filePath: string;
  expiresAt: string;
  /** Headers the client must send on the PUT exactly as given (they are signed into the URL). */
  requiredHeaders: Record<string, string>;
}

@Injectable()
export class GenerateAttachmentSignedUrlUseCase {
  constructor(private readonly uploads: TenantUploadService) {}

  async execute(
    input: GenerateAttachmentSignedUrlUseCaseInput,
  ): Promise<GenerateAttachmentSignedUrlUseCaseResult> {
    const { tenantId } = input;

    // Staged in the private bucket under tmp/ — not booking-scoped until promotion (see
    // docs/API_CONTRACTS.md). bookingId is no longer needed at upload time since
    // the destination path is only known once the booking is actually persisted.
    const filePath = `tmp/${tenantId}/${uuidv7()}/${input.fileName}`;

    // Reserved under the tenant write fence and bound to a placeholder generation (M27-S03c): a
    // purging tenant gets no URL, and a purge that deletes the object kills the URL it issued.
    const { signedUrl, expiresAt, requiredHeaders } = await this.uploads.issueWriteUrl({
      tenantId,
      storagePath: filePath,
      contentType: input.contentType,
    });

    return { signedUrl, filePath, expiresAt: expiresAt.toISOString(), requiredHeaders };
  }
}
