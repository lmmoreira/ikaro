import { Inject, Injectable } from '@nestjs/common';
import { TenantNotFoundError } from '../../domain/errors/platform-domain.error';
import { HotsiteBranding, HotsiteModule, HotsiteSeo } from '../../domain/hotsite-config.aggregate';
import { PLATFORM_OWNER_POLICY, PlatformOwnerPolicy } from '../../domain/platform-owner.policy';
import { ITenantRepository, TENANT_REPOSITORY } from '../ports/tenant-repository.port';
import { HotsiteContentReader } from '../services/hotsite-content-reader.service';

export interface GetHotsiteContentUseCaseInput {
  tenantId: string;
}

export interface GetHotsiteContentUseCaseResult {
  branding: HotsiteBranding;
  layout: HotsiteModule[];
  seo: HotsiteSeo;
  isPublished: boolean;
  updatedAt: Date;
  /** Whether the calling tenant is the platform owner: the editor offers TRIAL_SIGNUP_CTA only then. */
  isPlatformOwner: boolean;
}

@Injectable()
export class GetHotsiteContentUseCase {
  constructor(
    private readonly hotsiteContentReader: HotsiteContentReader,
    @Inject(TENANT_REPOSITORY) private readonly tenantRepo: ITenantRepository,
    @Inject(PLATFORM_OWNER_POLICY) private readonly platformOwnerPolicy: PlatformOwnerPolicy,
  ) {}

  async execute({
    tenantId,
  }: GetHotsiteContentUseCaseInput): Promise<GetHotsiteContentUseCaseResult> {
    const content = await this.hotsiteContentReader.readResolved(tenantId);
    const tenant = await this.tenantRepo.findById(tenantId);
    if (!tenant) throw new TenantNotFoundError(tenantId);

    return {
      branding: content.branding,
      layout: content.layout,
      seo: content.seo,
      isPublished: content.isPublished,
      updatedAt: content.updatedAt,
      isPlatformOwner: this.platformOwnerPolicy.isOwner(tenant.slug.value),
    };
  }
}
