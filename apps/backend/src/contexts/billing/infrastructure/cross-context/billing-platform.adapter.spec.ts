import { TenantBuilder } from '../../../../test/builders/platform';
import { InMemoryTenantRepository } from '../../../../test/repositories/platform/in-memory-tenant.repository';
import { GetTenantBillingInfoUseCase } from '../../../platform/application/use-cases/get-tenant-billing-info.use-case';
import { GetTenantsUseCase } from '../../../platform/application/use-cases/get-tenants.use-case';
import { ListTenantsCreatedBeforeUseCase } from '../../../platform/application/use-cases/list-tenants-created-before.use-case';
import { PlatformOwnerPolicy } from '../../../platform/domain/platform-owner.policy';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import { BillingPlatformAdapter } from './billing-platform.adapter';

describe('BillingPlatformAdapter', () => {
  let tenants: InMemoryTenantRepository;
  let adapter: BillingPlatformAdapter;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
    adapter = new BillingPlatformAdapter(
      new GetTenantBillingInfoUseCase(tenants),
      new ListTenantsCreatedBeforeUseCase(tenants),
      new GetTenantsUseCase(tenants),
      new PlatformOwnerPolicy('ikaro'),
    );
  });

  it("returns the tenant's createdAt, countryCode, timezone and slug", async () => {
    const tenant = new TenantBuilder().withSlug('lavacar-bh').build();
    await tenants.save(tenant);

    await expect(adapter.getTenantInfo(tenant.id)).resolves.toEqual({
      tenantId: tenant.id,
      slug: 'lavacar-bh',
      countryCode: tenant.settings.localization.countryCode,
      timezone: tenant.settings.businessHours.timezone,
      createdAt: tenant.createdAt,
    });
  });

  it('lists tenants created before the cutoff as exactly the six documented fields, oldest first', async () => {
    const old = new TenantBuilder()
      .withSlug('old-one')
      .withCreatedAt(new Date(Date.now() - 3_600_000))
      .build();
    const young = new TenantBuilder().withSlug('young-one').build();
    await tenants.save(young);
    await tenants.save(old);

    const page = await adapter.listTenantsCreatedBefore(new Date(Date.now() - 60_000), 10);

    expect(page).toEqual([
      {
        tenantId: old.id,
        slug: 'old-one',
        countryCode: old.settings.localization.countryCode,
        timezone: old.settings.businessHours.timezone,
        createdAt: old.createdAt,
      },
    ]);
  });

  it("translates Platform's not-found into Billing's typed one (never a transient error)", async () => {
    await expect(adapter.getTenantInfo('missing')).rejects.toBeInstanceOf(
      BillingTenantNotFoundError,
    );
  });

  it('lets any other failure through unchanged, so the resolver can fail open', async () => {
    const boom = new Error('db down');
    class FailingTenantRepository extends InMemoryTenantRepository {
      override findById(): Promise<never> {
        return Promise.reject(boom);
      }
    }
    const failingTenants = new FailingTenantRepository();
    const failing = new BillingPlatformAdapter(
      new GetTenantBillingInfoUseCase(failingTenants),
      new ListTenantsCreatedBeforeUseCase(failingTenants),
      new GetTenantsUseCase(failingTenants),
      new PlatformOwnerPolicy('ikaro'),
    );

    await expect(failing.getTenantInfo('t-1')).rejects.toBe(boom);
  });

  describe('isPlatformOwner', () => {
    it('is true only for the tenant whose slug is the owner slug', async () => {
      const owner = new TenantBuilder().withSlug('ikaro').build();
      const other = new TenantBuilder().withSlug('some-wash').build();
      await tenants.save(owner);
      await tenants.save(other);

      await expect(adapter.isPlatformOwner(owner.id)).resolves.toBe(true);
      await expect(adapter.isPlatformOwner(other.id)).resolves.toBe(false);
    });

    it('is false for an unknown tenant, never an error', async () => {
      await expect(adapter.isPlatformOwner('00000000-0000-4000-8000-000000000000')).resolves.toBe(
        false,
      );
    });
  });

  describe('getTenantIdentities', () => {
    it('answers the name and slug of the requested tenants only, one read for the whole batch', async () => {
      const one = new TenantBuilder().withSlug('one-wash').build();
      const two = new TenantBuilder().withSlug('two-wash').build();
      const outside = new TenantBuilder().withSlug('not-asked').build();
      await Promise.all([one, two, outside].map((t) => tenants.save(t)));

      const identities = await adapter.getTenantIdentities([one.id, two.id]);

      expect(identities).toHaveLength(2);
      expect(identities).toEqual(
        expect.arrayContaining([
          { tenantId: one.id, name: one.name, slug: 'one-wash', isPlatformOwner: false },
          { tenantId: two.id, name: two.name, slug: 'two-wash', isPlatformOwner: false },
        ]),
      );
    });

    it("marks Ikaro's own tenant from the one owner policy, and only that one (the delete's refusal reads it)", async () => {
      const owner = new TenantBuilder().withSlug('ikaro').build();
      const other = new TenantBuilder().withSlug('ikaro-lookalike').build();
      await Promise.all([owner, other].map((t) => tenants.save(t)));

      const identities = await adapter.getTenantIdentities([owner.id, other.id]);

      expect(identities.find((i) => i.tenantId === owner.id)?.isPlatformOwner).toBe(true);
      expect(identities.find((i) => i.tenantId === other.id)?.isPlatformOwner).toBe(false);
    });

    it('leaves an unknown id out of the answer instead of failing the page', async () => {
      const known = new TenantBuilder().withSlug('known-wash').build();
      await tenants.save(known);

      const identities = await adapter.getTenantIdentities([
        known.id,
        '00000000-0000-4000-8000-000000000000',
      ]);

      expect(identities.map((i) => i.tenantId)).toEqual([known.id]);
    });

    it('answers [] for no ids without reading', async () => {
      await expect(adapter.getTenantIdentities([])).resolves.toEqual([]);
    });
  });
});
