import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryTenantRepository } from '../../../../test/repositories/platform/in-memory-tenant.repository';
import { TenantBuilder } from '../../../../test/builders/platform/index';
import { TenantPurgingError } from '../../../../shared/domain/tenant-admission.errors';
import {
  TenantInactiveError,
  TenantNotFoundError,
} from '../../domain/errors/platform-domain.error';
import { RenameTenantUseCase } from './rename-tenant.use-case';

describe('RenameTenantUseCase', () => {
  let tenantRepo: InMemoryTenantRepository;
  let admitted: InMemoryTenantAdmittedTransaction;
  let useCase: RenameTenantUseCase;

  beforeEach(() => {
    tenantRepo = new InMemoryTenantRepository();
    admitted = new InMemoryTenantAdmittedTransaction();
    useCase = new RenameTenantUseCase(tenantRepo, admitted);
  });

  it('throws TenantNotFoundError when the tenant does not exist', async () => {
    await expect(
      useCase.execute({ tenantId: 'non-existent-id', name: 'Novo Nome' }),
    ).rejects.toThrow(TenantNotFoundError);
  });

  it('updates the tenant name', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);

    const result = await useCase.execute({ tenantId: tenant.id, name: 'Novo Nome Lavacar' });

    expect(result.name).toBe('Novo Nome Lavacar');
    const saved = await tenantRepo.findById(tenant.id);
    expect(saved!.name).toBe('Novo Nome Lavacar');
  });

  it('refuses_a_purging_tenant_and_writes_nothing', async () => {
    const tenant = new TenantBuilder().build();
    await tenantRepo.save(tenant);
    const save = jest.spyOn(tenantRepo, 'save');
    admitted.access.seedPurging(tenant.id);

    await expect(useCase.execute({ tenantId: tenant.id, name: 'Novo Nome' })).rejects.toThrow(
      TenantPurgingError,
    );

    expect(save).not.toHaveBeenCalled();
  });

  it('tenant isolation — renaming tenant A does not affect tenant B', async () => {
    const tenantA = new TenantBuilder().withSlug('rename-iso-a').build();
    const tenantB = new TenantBuilder().withSlug('rename-iso-b').build();
    await tenantRepo.save(tenantA);
    await tenantRepo.save(tenantB);

    await useCase.execute({ tenantId: tenantA.id, name: 'Tenant A Renamed' });

    const reloadedB = await tenantRepo.findById(tenantB.id);
    expect(reloadedB!.name).not.toBe('Tenant A Renamed');
  });

  it('throws TenantInactiveError when renaming an inactive tenant', async () => {
    const tenant = new TenantBuilder().withSlug('inactive-name').build();
    tenant.deactivate();
    await tenantRepo.save(tenant);

    await expect(useCase.execute({ tenantId: tenant.id, name: 'Novo Nome' })).rejects.toThrow(
      TenantInactiveError,
    );
  });
});
