import { InMemoryBookingPlatformPort } from '../../../../test/infrastructure/in-memory-booking-platform.port';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { ServiceBuilder } from '../../../../test/builders/booking/index';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { TenantPurgingError } from '../../../../shared/domain/tenant-admission.errors';
import { ServiceNotFoundError } from '../../domain/errors/booking-domain.error';
import { ActivateServiceUseCase } from './activate-service.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000001';
const TENANT_B = '10000000-0000-4000-8000-000000000002';

describe('ActivateServiceUseCase', () => {
  let repo: InMemoryServiceRepository;
  let bookingPlatform: InMemoryBookingPlatformPort;
  let useCase: ActivateServiceUseCase;
  let tx: InMemoryTenantAdmittedTransaction;

  beforeEach(() => {
    repo = new InMemoryServiceRepository();
    bookingPlatform = new InMemoryBookingPlatformPort();
    tx = new InMemoryTenantAdmittedTransaction();
    useCase = new ActivateServiceUseCase(repo, bookingPlatform, tx);
  });

  it('revalidates the public pages for the service tenant', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.deactivate();
    await repo.save(service);

    await useCase.execute({ id: service.id, tenantId: TENANT_A });

    expect(bookingPlatform.revalidatedTenantIds).toEqual([TENANT_A]);
  });

  it('sets isActive=true and returns { id, isActive: true }', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.deactivate();
    await repo.save(service);

    const result = await useCase.execute({ id: service.id, tenantId: TENANT_A });

    expect(result.id).toBe(service.id);
    expect(result.isActive).toBe(true);

    const persisted = await repo.findById(service.id, TENANT_A);
    expect(persisted!.isActive).toBe(true);
  });

  it('refuses_a_purging_tenant_and_writes_nothing', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.deactivate();
    await repo.save(service);
    tx.access.seedPurging(TENANT_A);

    await expect(useCase.execute({ id: service.id, tenantId: TENANT_A })).rejects.toThrow(
      TenantPurgingError,
    );

    const persisted = await repo.findById(service.id, TENANT_A);
    expect(persisted!.isActive).toBe(false);
    expect(bookingPlatform.revalidatedTenantIds).toEqual([]);
  });

  it('does NOT delete the row from the repository', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.deactivate();
    await repo.save(service);

    await useCase.execute({ id: service.id, tenantId: TENANT_A });

    const persisted = await repo.findById(service.id, TENANT_A);
    expect(persisted).not.toBeNull();
  });

  it('throws ServiceNotFoundError when service does not exist', async () => {
    await expect(useCase.execute({ id: 'non-existent-id', tenantId: TENANT_A })).rejects.toThrow(
      ServiceNotFoundError,
    );
  });

  it('throws ServiceNotFoundError when service belongs to a different tenant', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_B).build();
    service.deactivate();
    await repo.save(service);

    await expect(useCase.execute({ id: service.id, tenantId: TENANT_A })).rejects.toThrow(
      ServiceNotFoundError,
    );
  });

  it('is idempotent — activating an already-active service does not throw', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await repo.save(service);

    const result = await useCase.execute({ id: service.id, tenantId: TENANT_A });
    expect(result.isActive).toBe(true);
  });

  it('reads the service under a row lock (findByIdForUpdate), not a plain findById', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.deactivate();
    await repo.save(service);
    const findByIdForUpdateSpy = jest.spyOn(repo, 'findByIdForUpdate');
    const findByIdSpy = jest.spyOn(repo, 'findById');

    await useCase.execute({ id: service.id, tenantId: TENANT_A });

    expect(findByIdForUpdateSpy).toHaveBeenCalledWith(service.id, TENANT_A);
    expect(findByIdSpy).not.toHaveBeenCalled();
  });
});
