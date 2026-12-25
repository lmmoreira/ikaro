import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationConfigModule } from '../../shared/infrastructure/application-config.module';
import { StorageModule } from '../../shared/infrastructure/storage.module';
import { RequestModule } from '../../shared/request/request.module';
import { SharedCacheModule } from '../../shared/infrastructure/cache/shared-cache.module';
import { TENANT_DIRECTORY_PORT } from '../../shared/ports/tenant-directory.port';
import { PlatformSettingsModule } from './platform-settings.module';
import { APPLICATION_CONFIG, IApplicationConfig } from '../../shared/ports/application-config.port';
import { TENANT_SETTINGS_PORT } from '../../shared/ports/tenant-settings.port';
import { CHATBOT_MESSAGE_REPOSITORY } from './application/ports/chatbot-message-repository.port';
import { CHATBOT_PROVIDER_BALANCE_REPOSITORY } from './application/ports/chatbot-provider-balance-repository.port';
import { CHATBOT_SESSION_REPOSITORY } from './application/ports/chatbot-session-repository.port';
import { FRONTEND_REVALIDATION_PORT } from './application/ports/frontend-revalidation.port';
import { HOTSITE_CONFIG_REPOSITORY } from './application/ports/hotsite-config-repository.port';
import { LEAD_FORM_CONFIG_REPOSITORY } from './application/ports/lead-form-config-repository.port';
import { LEAD_FORM_SUBMISSION_REPOSITORY } from './application/ports/lead-form-submission-repository.port';
import {
  ANTHROPIC_LLM_PROVIDER,
  FAKE_LLM_PROVIDER,
  OPENAI_LLM_PROVIDER,
  OPENROUTER_LLM_PROVIDER,
} from './application/ports/llm-provider.port';
import { TEMPLATE_CATALOGUE } from './application/ports/template-catalogue.port';
import { TENANT_REPOSITORY } from './application/ports/tenant-repository.port';
import { CLOUDFLARE_TURNSTILE_PROVIDER } from './application/ports/turnstile-verifier.port';
import { llmProviderRegistryProvider } from './infrastructure/llm/llm-provider-registry.provider';
import { HotsiteImagePathsService } from './domain/services/hotsite-image-paths.service';
import { HotsiteImageUrlResolver } from './domain/services/hotsite-image-url-resolver.service';
import { ChatbotBalancePollJob } from './application/jobs/chatbot-balance-poll.job';
import { ChatbotRetentionPurgeJob } from './application/jobs/chatbot-retention-purge.job';
import { LeadFormRetentionPurgeJob } from './application/jobs/lead-form-retention-purge.job';
import { ApplyHotsiteTemplateUseCase } from './application/use-cases/apply-hotsite-template.use-case';
import { DeleteHotsiteImageUseCase } from './application/use-cases/delete-hotsite-image.use-case';
import { FeatureBookingPhotoUseCase } from './application/use-cases/feature-booking-photo.use-case';
import { GenerateHotsiteImageReadSignedUrlUseCase } from './application/use-cases/generate-hotsite-image-read-signed-url.use-case';
import { GenerateHotsiteImageSignedUrlUseCase } from './application/use-cases/generate-hotsite-image-signed-url.use-case';
import { GetChatbotCapStatusUseCase } from './application/use-cases/get-chatbot-cap-status.use-case';
import { GetChatbotStatusUseCase } from './application/use-cases/get-chatbot-status.use-case';
import { GetHotsiteContentUseCase } from './application/use-cases/get-hotsite-content.use-case';
import { GetHotsiteManifestUseCase } from './application/use-cases/get-hotsite-manifest.use-case';
import { CreateLeadFormSubmissionUseCase } from './application/use-cases/create-lead-form-submission.use-case';
import { GetLeadFormConfigUseCase } from './application/use-cases/get-lead-form-config.use-case';
import { GetLeadFormFilterOptionsUseCase } from './application/use-cases/get-lead-form-filter-options.use-case';
import { LeadFormPublicConfigService } from './application/services/lead-form-public-config.service';
import { GetLeadFormPublicConfigUseCase } from './application/use-cases/get-lead-form-public-config.use-case';
import { GetLeadFormStatusUseCase } from './application/use-cases/get-lead-form-status.use-case';
import { GetLeadFormSubmissionUseCase } from './application/use-cases/get-lead-form-submission.use-case';
import { ListLeadFormSubmissionsUseCase } from './application/use-cases/list-lead-form-submissions.use-case';
import { GetTenantByIdUseCase } from './application/use-cases/get-tenant-by-id.use-case';
import { GetTenantBySlugUseCase } from './application/use-cases/get-tenant-by-slug.use-case';
import { GetTenantsUseCase } from './application/use-cases/get-tenants.use-case';
import { ListHotsiteTemplatesUseCase } from './application/use-cases/list-hotsite-templates.use-case';
import { ListPublishedHotsitesUseCase } from './application/use-cases/list-published-hotsites.use-case';
import { CheckSlugAvailabilityUseCase } from './application/use-cases/check-slug-availability.use-case';
import { SLUG_POLICY, SlugPolicy } from './domain/slug-policy';
import { ProvisionTenantUseCase } from './application/use-cases/provision-tenant.use-case';
import { TenantProvisioningService } from './application/services/tenant-provisioning.service';
import { SignupTenantUseCase } from './application/use-cases/signup-tenant.use-case';
import { ValidateSignupUseCase } from './application/use-cases/validate-signup.use-case';
import { InternalSignupController } from './infrastructure/controllers/internal-signup.controller';
import { PublishHotsiteUseCase } from './application/use-cases/publish-hotsite.use-case';
import { RenameTenantUseCase } from './application/use-cases/rename-tenant.use-case';
import { RevalidateTenantHotsiteUseCase } from './application/use-cases/revalidate-tenant-hotsite.use-case';
import { ChatbotConfigResolver } from './application/services/chatbot-config-resolver.service';
import { SendChatMessageUseCase } from './application/use-cases/send-chat-message.use-case';
import { UnpublishHotsiteUseCase } from './application/use-cases/unpublish-hotsite.use-case';
import { UpdateHotsiteContentUseCase } from './application/use-cases/update-hotsite-content.use-case';
import { UpdateTenantSettingsUseCase } from './application/use-cases/update-tenant-settings.use-case';
import { ChatbotMessageEntity } from './infrastructure/entities/chatbot-message.entity';
import { ChatbotProviderBalanceEntity } from './infrastructure/entities/chatbot-provider-balance.entity';
import { ChatbotSessionEntity } from './infrastructure/entities/chatbot-session.entity';
import { HotsiteConfigEntity } from './infrastructure/entities/hotsite-config.entity';
import { LeadFormAnswerEntity } from './infrastructure/entities/lead-form-answer.entity';
import { LeadFormConfigEntity } from './infrastructure/entities/lead-form-config.entity';
import { LeadFormSubmissionEntity } from './infrastructure/entities/lead-form-submission.entity';
import { TenantEntity } from './infrastructure/entities/tenant.entity';
import { FrontendRevalidationAdapter } from './infrastructure/frontend-revalidation/frontend-revalidation.adapter';
import { PlatformTenantDirectoryAdapter } from './infrastructure/cross-context/platform-tenant-directory.adapter';
import { PlatformTenantSettingsAdapter } from './infrastructure/cross-context/platform-tenant-settings.adapter';
import { AnthropicLlmAdapter } from './infrastructure/llm/anthropic-llm.adapter';
import { FakeLlmAdapter } from './infrastructure/llm/fake-llm.adapter';
import { OpenAiLlmAdapter } from './infrastructure/llm/openai-llm.adapter';
import { OPENROUTER_CREDITS_PORT } from './application/ports/openrouter-credits.port';
import { OpenRouterCreditsClient } from './infrastructure/llm/openrouter-credits.client';
import { OpenRouterLlmAdapter } from './infrastructure/llm/openrouter-llm.adapter';
import { CloudflareTurnstileAdapter } from './infrastructure/turnstile/cloudflare-turnstile.adapter';
import { HotsiteContentReader } from './application/services/hotsite-content-reader.service';
import { HotsiteImagePromotionService } from './application/services/hotsite-image-promotion.service';
import { HotsiteTemplateMaterializer } from './application/services/hotsite-template-materializer.service';
import { PackageTemplateCatalogueAdapter } from './infrastructure/package-template-catalogue/package-template-catalogue.adapter';
import { ChatbotController } from './infrastructure/controllers/chatbot.controller';
import { CronChatbotController } from './infrastructure/controllers/cron-chatbot.controller';
import { CronLeadFormController } from './infrastructure/controllers/cron-lead-form.controller';
import { ChatbotBalancePollTriggerHandler } from './infrastructure/events/chatbot-balance-poll-trigger.handler';
import { ChatbotRetentionPurgeTriggerHandler } from './infrastructure/events/chatbot-retention-purge-trigger.handler';
import { LeadFormRetentionPurgeTriggerHandler } from './infrastructure/events/lead-form-retention-purge-trigger.handler';
import { HotsiteAdminController } from './infrastructure/controllers/hotsite-admin.controller';
import { HotsiteController } from './infrastructure/controllers/hotsite.controller';
import { LeadFormController } from './infrastructure/controllers/lead-form.controller';
import { LeadFormPublicController } from './infrastructure/controllers/lead-form-public.controller';
import { InternalSlugController } from './infrastructure/controllers/internal-slug.controller';
import { InternalTenantController } from './infrastructure/controllers/internal-tenant.controller';
import { InternalTenantReadController } from './infrastructure/controllers/internal-tenant-read.controller';
import { TenantController } from './infrastructure/controllers/tenant.controller';
import { TenantSettingsController } from './infrastructure/controllers/tenant-settings.controller';
import { CachingHotsiteConfigRepository } from './infrastructure/repositories/caching-hotsite-config.repository';
import { CachingTenantRepository } from './infrastructure/repositories/caching-tenant.repository';
import { TypeOrmChatbotMessageRepository } from './infrastructure/repositories/typeorm-chatbot-message.repository';
import { TypeOrmChatbotProviderBalanceRepository } from './infrastructure/repositories/typeorm-chatbot-provider-balance.repository';
import { TypeOrmChatbotSessionRepository } from './infrastructure/repositories/typeorm-chatbot-session.repository';
import { TypeOrmHotsiteConfigRepository } from './infrastructure/repositories/typeorm-hotsite-config.repository';
import { TypeOrmLeadFormConfigRepository } from './infrastructure/repositories/typeorm-lead-form-config.repository';
import { TypeOrmLeadFormSubmissionRepository } from './infrastructure/repositories/typeorm-lead-form-submission.repository';
import { TypeOrmTenantRepository } from './infrastructure/repositories/typeorm-tenant.repository';
import { PlatformAuditLogHandler } from './infrastructure/events/platform-audit-log.handler';
import { SubscriptionReactivatedHotsiteRevalidationHandler } from './infrastructure/events/subscription-reactivated-hotsite-revalidation.handler';
import { PlanChangedHotsiteRevalidationHandler } from './infrastructure/events/plan-changed-hotsite-revalidation.handler';
import { SubscriptionSuspendedHotsiteRevalidationHandler } from './infrastructure/events/subscription-suspended-hotsite-revalidation.handler';
import { AuditLogModule } from '../../shared/infrastructure/audit-log/audit-log.module';

@Module({
  imports: [
    AuditLogModule,
    TypeOrmModule.forFeature([
      TenantEntity,
      HotsiteConfigEntity,
      LeadFormConfigEntity,
      ChatbotSessionEntity,
      ChatbotMessageEntity,
      ChatbotProviderBalanceEntity,
      LeadFormSubmissionEntity,
      LeadFormAnswerEntity,
    ]),
    ApplicationConfigModule,
    // The one `PLATFORM_OWNER_POLICY` (UC-131, M26-S42): provided and exported there, so Billing's owner
    // guard and Platform's hotsite use cases read the same instance, built from one variable.
    PlatformSettingsModule,
    RequestModule,
    StorageModule,
    SharedCacheModule,
  ],
  controllers: [
    ChatbotController,
    CronChatbotController,
    CronLeadFormController,
    HotsiteAdminController,
    HotsiteController,
    LeadFormController,
    LeadFormPublicController,
    InternalSlugController,
    InternalSignupController,
    InternalTenantController,
    InternalTenantReadController,
    TenantController,
    TenantSettingsController,
  ],
  providers: [
    TypeOrmTenantRepository,
    CachingTenantRepository,
    { provide: TENANT_REPOSITORY, useClass: CachingTenantRepository },
    TypeOrmHotsiteConfigRepository,
    CachingHotsiteConfigRepository,
    { provide: HOTSITE_CONFIG_REPOSITORY, useClass: CachingHotsiteConfigRepository },
    { provide: LEAD_FORM_CONFIG_REPOSITORY, useClass: TypeOrmLeadFormConfigRepository },
    { provide: CHATBOT_SESSION_REPOSITORY, useClass: TypeOrmChatbotSessionRepository },
    { provide: CHATBOT_MESSAGE_REPOSITORY, useClass: TypeOrmChatbotMessageRepository },
    {
      provide: CHATBOT_PROVIDER_BALANCE_REPOSITORY,
      useClass: TypeOrmChatbotProviderBalanceRepository,
    },
    { provide: LEAD_FORM_SUBMISSION_REPOSITORY, useClass: TypeOrmLeadFormSubmissionRepository },
    { provide: TENANT_SETTINGS_PORT, useClass: PlatformTenantSettingsAdapter },
    { provide: TENANT_DIRECTORY_PORT, useClass: PlatformTenantDirectoryAdapter },
    { provide: OPENROUTER_LLM_PROVIDER, useClass: OpenRouterLlmAdapter },
    { provide: ANTHROPIC_LLM_PROVIDER, useClass: AnthropicLlmAdapter },
    { provide: OPENAI_LLM_PROVIDER, useClass: OpenAiLlmAdapter },
    { provide: FAKE_LLM_PROVIDER, useClass: FakeLlmAdapter },
    { provide: CLOUDFLARE_TURNSTILE_PROVIDER, useClass: CloudflareTurnstileAdapter },
    llmProviderRegistryProvider,
    {
      // Built once: the owner slug is the only runtime input, null when the variable is unset.
      provide: SLUG_POLICY,
      useFactory: (config: IApplicationConfig) =>
        new SlugPolicy(config.getOptional('PLATFORM_OWNER_TENANT_SLUG')),
      inject: [APPLICATION_CONFIG],
    },
    HotsiteContentReader,
    { provide: FRONTEND_REVALIDATION_PORT, useClass: FrontendRevalidationAdapter },
    HotsiteImagePathsService,
    HotsiteImagePromotionService,
    HotsiteImageUrlResolver,
    { provide: TEMPLATE_CATALOGUE, useClass: PackageTemplateCatalogueAdapter },
    HotsiteTemplateMaterializer,
    ApplyHotsiteTemplateUseCase,
    ListHotsiteTemplatesUseCase,
    DeleteHotsiteImageUseCase,
    FeatureBookingPhotoUseCase,
    GenerateHotsiteImageReadSignedUrlUseCase,
    GenerateHotsiteImageSignedUrlUseCase,
    ChatbotBalancePollJob,
    ChatbotBalancePollTriggerHandler,
    { provide: OPENROUTER_CREDITS_PORT, useClass: OpenRouterCreditsClient },
    ChatbotRetentionPurgeJob,
    ChatbotRetentionPurgeTriggerHandler,
    LeadFormRetentionPurgeJob,
    LeadFormRetentionPurgeTriggerHandler,
    PlatformAuditLogHandler,
    RevalidateTenantHotsiteUseCase,
    SubscriptionSuspendedHotsiteRevalidationHandler,
    SubscriptionReactivatedHotsiteRevalidationHandler,
    PlanChangedHotsiteRevalidationHandler,
    CreateLeadFormSubmissionUseCase,
    GetChatbotCapStatusUseCase,
    GetChatbotStatusUseCase,
    ChatbotConfigResolver,
    GetHotsiteContentUseCase,
    GetHotsiteManifestUseCase,
    GetLeadFormConfigUseCase,
    GetLeadFormFilterOptionsUseCase,
    LeadFormPublicConfigService,
    GetLeadFormPublicConfigUseCase,
    GetLeadFormStatusUseCase,
    GetLeadFormSubmissionUseCase,
    ListLeadFormSubmissionsUseCase,
    GetTenantByIdUseCase,
    GetTenantBySlugUseCase,
    GetTenantsUseCase,
    ListPublishedHotsitesUseCase,
    CheckSlugAvailabilityUseCase,
    ValidateSignupUseCase,
    SignupTenantUseCase,
    TenantProvisioningService,
    ProvisionTenantUseCase,
    PublishHotsiteUseCase,
    RenameTenantUseCase,
    SendChatMessageUseCase,
    UnpublishHotsiteUseCase,
    UpdateHotsiteContentUseCase,
    UpdateTenantSettingsUseCase,
  ],
  exports: [
    GetTenantByIdUseCase,
    GetTenantsUseCase,
    GetHotsiteContentUseCase,
    TENANT_SETTINGS_PORT,
    TENANT_DIRECTORY_PORT,
    // The tenant purge's root step (`PlatformPurgeModule`, M27-S14) erases these.
    TENANT_REPOSITORY,
    CHATBOT_MESSAGE_REPOSITORY,
    CHATBOT_SESSION_REPOSITORY,
    LEAD_FORM_SUBMISSION_REPOSITORY,
    LEAD_FORM_CONFIG_REPOSITORY,
    HOTSITE_CONFIG_REPOSITORY,
    FRONTEND_REVALIDATION_PORT,
  ],
})
export class PlatformModule {}
