import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { IStorageService, STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import {
  HotsiteNotFoundError,
  TenantNotFoundError,
} from '../../domain/errors/platform-domain.error';
import {
  HotsiteBranding,
  HotsiteConfig,
  HotsiteModule,
  HotsiteModuleData,
  HotsiteSeo,
} from '../../domain/hotsite-config.aggregate';
import { LeadFormConfig } from '../../domain/lead-form-config.aggregate';
import { PLATFORM_OWNER_POLICY, PlatformOwnerPolicy } from '../../domain/platform-owner.policy';
import { HotsiteImagePathsService } from '../../domain/services/hotsite-image-paths.service';
import { HotsiteImageUrlResolver } from '../../domain/services/hotsite-image-url-resolver.service';
import { HotsiteImagePromotionService } from '../services/hotsite-image-promotion.service';
import {
  HOTSITE_CONFIG_REPOSITORY,
  IHotsiteConfigRepository,
} from '../ports/hotsite-config-repository.port';
import {
  ILeadFormConfigRepository,
  LEAD_FORM_CONFIG_REPOSITORY,
} from '../ports/lead-form-config-repository.port';
import { ITenantRepository, TENANT_REPOSITORY } from '../ports/tenant-repository.port';
import { UpdateHotsiteContentDto } from '../dtos/update-hotsite-content.dto';

export type UpdateHotsiteContentUseCaseInput = UpdateHotsiteContentDto & { tenantId: string };

export interface UpdateHotsiteContentUseCaseResult {
  branding: HotsiteBranding;
  layout: HotsiteModule[];
  seo: HotsiteSeo;
  isPublished: boolean;
  /** Whether the saving tenant is the platform owner: the editor offers TRIAL_SIGNUP_CTA only then. */
  isPlatformOwner: boolean;
}

/**
 * Also writes LeadFormConfig (audienceMode/questions) in the same transaction when either is
 * present in the request — folded in at M20-S08 (previously a separate, near-duplicate
 * UpdateLeadFormModuleUseCase behind its own PATCH /v1/tenants/lead-form/config endpoint; see
 * docs/DOMAIN_MODEL.md § LeadFormConfig "Cross-aggregate save"). LeadFormConfig stays a
 * genuinely separate aggregate/table from HotsiteConfig.layout[] — audienceMode/questions must
 * never be persisted into a module's own layout[].data, since that's what the public manifest
 * cache serves; only this use case's own two extra fields carry them.
 */
@Injectable()
export class UpdateHotsiteContentUseCase {
  constructor(
    @Inject(HOTSITE_CONFIG_REPOSITORY)
    private readonly hotsiteConfigRepo: IHotsiteConfigRepository,
    @Inject(LEAD_FORM_CONFIG_REPOSITORY)
    private readonly leadFormConfigRepo: ILeadFormConfigRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenantRepo: ITenantRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    private readonly imagePathsService: HotsiteImagePathsService,
    private readonly imagePromotionService: HotsiteImagePromotionService,
    private readonly imageUrlResolver: HotsiteImageUrlResolver,
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
    @Inject(PLATFORM_OWNER_POLICY) private readonly platformOwnerPolicy: PlatformOwnerPolicy,
  ) {}

  async execute(dto: UpdateHotsiteContentUseCaseInput): Promise<UpdateHotsiteContentUseCaseResult> {
    const { tenantId, audienceMode, questions } = dto;
    const config = await this.hotsiteConfigRepo.findByTenantId(tenantId);
    if (!config) throw new HotsiteNotFoundError(tenantId);

    // Captured before the merge — needed to detect "was this field pointing at a permanent
    // object that the merged value no longer references" (delete-previous-on-replace).
    const oldPaths = this.imagePathsService.collect(config.branding, config.layout, config.seo);
    const merged = this.mergeContent(config, dto);

    const { branding, layout, seo, promotions } =
      await this.imagePromotionService.prepareImagePromotion(
        merged.branding,
        merged.layout,
        merged.seo,
        tenantId,
      );

    const deletions = this.imagePromotionService.computeDeletions(
      oldPaths,
      branding,
      layout,
      seo,
      tenantId,
    );

    const leadFormConfig = await this.resolveLeadFormConfig(tenantId, audienceMode, questions);

    let isPlatformOwner = false;
    await this.tx.run(tenantId, async () => {
      // Locked and re-read here, not before the transaction — carouselDays vs.
      // maxBookingAdvanceDays is a cross-aggregate invariant (Tenant vs. HotsiteConfig). Reading
      // the tenant's settings before opening the transaction would validate against a value that
      // a concurrent settings update could change before this save actually commits.
      // findByIdForUpdate's row lock serializes against that update instead of racing it.
      const tenant = await this.tenantRepo.findByIdForUpdate(tenantId);
      if (!tenant) throw new TenantNotFoundError(tenantId);

      isPlatformOwner = this.platformOwnerPolicy.isOwner(tenant.slug.value);
      config.updateContent(branding, layout, seo, {
        maxBookingAdvanceDays: tenant.settings.booking.maxBookingAdvanceDays,
        isPlatformOwner,
      });

      await this.hotsiteConfigRepo.save(config);
      if (leadFormConfig) await this.leadFormConfigRepo.save(leadFormConfig);
      await this.imagePromotionService.beginImagePromotion(tenantId, promotions);
      await this.tx.scheduleAfterCommit(() =>
        this.imagePromotionService.executeImagePromotion(promotions, deletions),
      );
    });

    return this.buildResult(config, isPlatformOwner);
  }

  // Symmetric with GetHotsiteContentUseCase/HotsiteContentReader.readResolved: stored fields
  // are raw storage paths, not displayable URLs. Without this, the frontend receives a raw
  // path here (unlike the resolved URL it gets from GET) and falls back to reconstructing one
  // client-side — a reconstruction that only happens to match `getPublicUrl()`'s real
  // `base/bucket/path` shape when the environment's public base URL bakes the bucket name in,
  // which local dev's `.env` does but staging's Terraform-provisioned base URL deliberately
  // does not (host-only, to allow a future custom-domain/CDN swap) — so the reopened editor
  // silently shows a broken image after any Publish in staging/prod.
  private buildResult(
    config: HotsiteConfig,
    isPlatformOwner: boolean,
  ): UpdateHotsiteContentUseCaseResult {
    const resolved = this.imageUrlResolver.resolve(
      config.branding,
      config.layout,
      config.seo,
      (storagePath) => this.storageService.getPublicUrl(storagePath),
    );

    return {
      branding: resolved.branding,
      layout: resolved.layout,
      seo: resolved.seo,
      isPublished: config.isPublished,
      isPlatformOwner,
    };
  }

  private async resolveLeadFormConfig(
    tenantId: string,
    audienceMode: UpdateHotsiteContentUseCaseInput['audienceMode'],
    questions: UpdateHotsiteContentUseCaseInput['questions'],
  ): Promise<LeadFormConfig | undefined> {
    if (audienceMode === undefined && questions === undefined) return undefined;

    const leadFormConfig =
      (await this.leadFormConfigRepo.findByTenantId(tenantId)) ?? LeadFormConfig.create(tenantId);
    if (audienceMode !== undefined) leadFormConfig.updateAudienceMode(audienceMode);
    if (questions !== undefined) leadFormConfig.updateQuestions(questions);
    return leadFormConfig;
  }

  private mergeContent(
    config: HotsiteConfig,
    dto: UpdateHotsiteContentUseCaseInput,
  ): { branding: HotsiteBranding; layout: HotsiteModule[]; seo: HotsiteSeo } {
    return {
      branding: dto.branding ? { ...config.branding, ...dto.branding } : config.branding,
      layout: dto.layout ? this.toDomainLayout(dto.layout) : config.layout,
      seo: dto.seo ? { ...config.seo, ...dto.seo } : config.seo,
    };
  }

  private toDomainLayout(layout: UpdateHotsiteContentDto['layout']): HotsiteModule[] {
    return (layout ?? []).map((module) => ({
      type: module.type,
      enabled: module.enabled,
      // The request schema is a discriminated union per module type, but the domain keeps one
      // HotsiteModule shape — the per-type narrowing is not carried across that boundary.
      data: module.data as HotsiteModuleData,
      // Rebuilt field by field, so `presentation` must be carried explicitly: omitting it here
      // would silently drop it on every save even with every schema updated.
      ...(module.presentation === undefined ? {} : { presentation: module.presentation }),
    }));
  }
}
