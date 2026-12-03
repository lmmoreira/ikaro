import { HotsiteConfigBuilder, TenantBuilder } from '../../../../test/builders/platform';
import { InMemoryHotsiteConfigRepository } from '../../../../test/repositories/platform/in-memory-hotsite-config.repository';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { InMemoryTenantRepository } from '../../../../test/repositories/platform/in-memory-tenant.repository';
import {
  HotsiteNotFoundError,
  TenantNotFoundError,
} from '../../domain/errors/platform-domain.error';
import { DEFAULT_HOTSITE_BRANDING, HotsiteBranding } from '../../domain/hotsite-config.aggregate';
import { PlatformOwnerPolicy } from '../../domain/platform-owner.policy';
import { HotsiteImageUrlResolver } from '../../domain/services/hotsite-image-url-resolver.service';
import { HotsiteContentReader } from '../services/hotsite-content-reader.service';
import { GetHotsiteContentUseCase } from './get-hotsite-content.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000001';
const TENANT_B = '10000000-0000-4000-8000-000000000002';
const OWNER_SLUG = 'ikaro';

describe('GetHotsiteContentUseCase', () => {
  let repo: InMemoryHotsiteConfigRepository;
  let storageService: InMemoryStorageService;
  let tenantRepo: InMemoryTenantRepository;
  let reader: HotsiteContentReader;
  let useCase: GetHotsiteContentUseCase;

  const buildUseCase = (ownerSlug: string | null): GetHotsiteContentUseCase =>
    new GetHotsiteContentUseCase(reader, tenantRepo, new PlatformOwnerPolicy(ownerSlug));

  beforeEach(async () => {
    repo = new InMemoryHotsiteConfigRepository();
    storageService = new InMemoryStorageService();
    tenantRepo = new InMemoryTenantRepository();
    await tenantRepo.save(new TenantBuilder().withId(TENANT_A).withSlug('lavacar').build());
    await tenantRepo.save(new TenantBuilder().withId(TENANT_B).withSlug(OWNER_SLUG).build());
    reader = new HotsiteContentReader(repo, storageService, new HotsiteImageUrlResolver());
    useCase = buildUseCase(OWNER_SLUG);
  });

  it('throws HotsiteNotFoundError when no config exists for the tenant', async () => {
    await expect(useCase.execute({ tenantId: TENANT_A })).rejects.toBeInstanceOf(
      HotsiteNotFoundError,
    );
  });

  it('returns branding, layout, seo, isPublished, and updatedAt regardless of publish status', async () => {
    const config = new HotsiteConfigBuilder().withTenantId(TENANT_A).buildWithContent();
    await repo.save(config);

    const result = await useCase.execute({ tenantId: TENANT_A });

    expect(result.isPublished).toBe(false);
    expect(result.branding).toEqual(config.branding);
    expect(result.layout).toEqual(config.layout);
    expect(result.seo).toEqual(config.seo);
    expect(result.updatedAt).toEqual(config.updatedAt);
  });

  it('resolves branding.logoUrl to the same permanent public URL the public manifest uses', async () => {
    const branding: HotsiteBranding = {
      ...DEFAULT_HOTSITE_BRANDING,
      logoUrl: 'tenants/tenant-a/hotsite/branding/logo.png',
    };
    const config = new HotsiteConfigBuilder().withTenantId(TENANT_A).buildWithContent(branding);
    await repo.save(config);

    const result = await useCase.execute({ tenantId: TENANT_A });

    expect(result.branding.logoUrl).toBe(
      storageService.getPublicUrl('tenants/tenant-a/hotsite/branding/logo.png'),
    );
  });

  describe('isPlatformOwner', () => {
    it('is true only for the tenant whose slug is the platform owner slug', async () => {
      await repo.save(new HotsiteConfigBuilder().withTenantId(TENANT_A).buildWithContent());
      await repo.save(new HotsiteConfigBuilder().withTenantId(TENANT_B).buildWithContent());

      const other = await useCase.execute({ tenantId: TENANT_A });
      const owner = await useCase.execute({ tenantId: TENANT_B });

      expect(other.isPlatformOwner).toBe(false);
      expect(owner.isPlatformOwner).toBe(true);
    });

    it('is false for every tenant when the owner slug is not configured, and does not throw', async () => {
      await repo.save(new HotsiteConfigBuilder().withTenantId(TENANT_B).buildWithContent());

      const result = await buildUseCase(null).execute({ tenantId: TENANT_B });

      expect(result.isPlatformOwner).toBe(false);
    });

    it('throws TenantNotFoundError when the tenant does not exist', async () => {
      const unknownTenant = '10000000-0000-4000-8000-000000000099';
      await repo.save(new HotsiteConfigBuilder().withTenantId(unknownTenant).buildWithContent());

      await expect(useCase.execute({ tenantId: unknownTenant })).rejects.toBeInstanceOf(
        TenantNotFoundError,
      );
    });
  });

  it('tenant isolation: does not return another tenant hotsite config', async () => {
    const configB = new HotsiteConfigBuilder().withTenantId(TENANT_B).buildPublished();
    await repo.save(configB);

    await expect(useCase.execute({ tenantId: TENANT_A })).rejects.toBeInstanceOf(
      HotsiteNotFoundError,
    );
  });
});
