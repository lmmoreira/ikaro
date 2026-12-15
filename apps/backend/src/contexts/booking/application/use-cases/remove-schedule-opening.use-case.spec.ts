import { futureDate } from '../../../../test/utils/date-helpers';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryTenantLock } from '../../../../test/infrastructure/in-memory-tenant-lock';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { ScheduleOpeningBuilder } from '../../../../test/builders/booking/index';
import { RemoveScheduleOpeningUseCase } from './remove-schedule-opening.use-case';
import {
  ResourceScopedScheduleRemovalForbiddenError,
  ScheduleOpeningNotFoundError,
  TenantOpeningHasResourceDependentsError,
} from '../../domain/errors/booking-domain.error';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';
const OTHER_TENANT_ID = '00000000-0000-7000-8000-000000000099';

describe('RemoveScheduleOpeningUseCase', () => {
  let repo: InMemoryScheduleOpeningRepository;
  let tenantLock: InMemoryTenantLock;
  let useCase: RemoveScheduleOpeningUseCase;

  beforeEach(() => {
    repo = new InMemoryScheduleOpeningRepository();
    tenantLock = new InMemoryTenantLock();
    const tx = new InMemoryTenantAdmittedTransaction();
    useCase = new RemoveScheduleOpeningUseCase(repo, tenantLock, tx);
  });

  it('deletes an existing opening', async () => {
    const opening = new ScheduleOpeningBuilder()
      .withTenantId(TENANT_ID)
      .withDate(futureDate(5))
      .build();
    await repo.save(opening);

    await useCase.execute({ id: opening.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

    const stored = await repo.findById(opening.id, TENANT_ID);
    expect(stored).toBeNull();
  });

  it('throws ScheduleOpeningNotFoundError for unknown id', async () => {
    await expect(
      useCase.execute({
        id: '00000000-0000-7000-8000-000000000099',
        tenantId: TENANT_ID,
        actorRole: 'MANAGER',
      }),
    ).rejects.toThrow(ScheduleOpeningNotFoundError);
  });

  it('throws ScheduleOpeningNotFoundError for opening belonging to another tenant', async () => {
    const opening = new ScheduleOpeningBuilder()
      .withTenantId(OTHER_TENANT_ID)
      .withDate(futureDate(5))
      .build();
    await repo.save(opening);

    await expect(
      useCase.execute({ id: opening.id, tenantId: TENANT_ID, actorRole: 'MANAGER' }),
    ).rejects.toThrow(ScheduleOpeningNotFoundError);
  });

  describe('tenant-opening deletion cascade (M21 Cluster 1)', () => {
    const RESOURCE_ID = '00000000-0000-7000-8000-000000000003';

    it('throws TenantOpeningHasResourceDependentsError when a resource-scoped opening depends on it', async () => {
      const date = futureDate(5);
      const tenantWide = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withDate(date)
        .build();
      await repo.save(tenantWide);
      await repo.save(
        new ScheduleOpeningBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(date)
          .build(),
      );

      await expect(
        useCase.execute({ id: tenantWide.id, tenantId: TENANT_ID, actorRole: 'MANAGER' }),
      ).rejects.toThrow(TenantOpeningHasResourceDependentsError);

      const stored = await repo.findById(tenantWide.id, TENANT_ID);
      expect(stored).not.toBeNull();
    });

    it('allows deleting a tenant-wide opening with no resource-scoped dependents', async () => {
      const date = futureDate(5);
      const tenantWide = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withDate(date)
        .build();
      await repo.save(tenantWide);

      await useCase.execute({ id: tenantWide.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

      const stored = await repo.findById(tenantWide.id, TENANT_ID);
      expect(stored).toBeNull();
    });

    it('never blocks deleting a resource-scoped opening directly', async () => {
      const date = futureDate(5);
      const scoped = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withResourceId(RESOURCE_ID)
        .withDate(date)
        .build();
      await repo.save(scoped);

      await useCase.execute({ id: scoped.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

      const stored = await repo.findById(scoped.id, TENANT_ID);
      expect(stored).toBeNull();
    });

    it('acquires the (tenantId, date) lock before checking for resource-scoped dependents', async () => {
      const date = futureDate(5);
      const tenantWide = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withDate(date)
        .build();
      await repo.save(tenantWide);
      const lockSpy = jest.spyOn(tenantLock, 'lockTenantDay');

      await useCase.execute({ id: tenantWide.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

      expect(lockSpy).toHaveBeenCalledWith(TENANT_ID, date);
    });

    it('does not acquire the lock when deleting a resource-scoped opening directly', async () => {
      const date = futureDate(5);
      const scoped = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withResourceId(RESOURCE_ID)
        .withDate(date)
        .build();
      await repo.save(scoped);
      const lockSpy = jest.spyOn(tenantLock, 'lockTenantDay');

      await useCase.execute({ id: scoped.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

      expect(lockSpy).not.toHaveBeenCalled();
    });
  });

  describe('resource-scoped opening is MANAGER-only to remove (UC-010d, like create)', () => {
    const RESOURCE_ID = '00000000-0000-7000-8000-000000000003';

    it('NEVER deletes a resource-scoped opening for a STAFF actor, and rejects with the forbidden error', async () => {
      const scoped = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withResourceId(RESOURCE_ID)
        .withDate(futureDate(5))
        .build();
      await repo.save(scoped);
      const deleteSpy = jest.spyOn(repo, 'delete');
      const lockSpy = jest.spyOn(tenantLock, 'lockTenantDay');

      await expect(
        useCase.execute({ id: scoped.id, tenantId: TENANT_ID, actorRole: 'STAFF' }),
      ).rejects.toThrow(ResourceScopedScheduleRemovalForbiddenError);

      expect(deleteSpy).not.toHaveBeenCalled();
      expect(lockSpy).not.toHaveBeenCalled();
      expect(await repo.findById(scoped.id, TENANT_ID)).not.toBeNull();
    });

    it('lets a MANAGER delete a resource-scoped opening', async () => {
      const scoped = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withResourceId(RESOURCE_ID)
        .withDate(futureDate(5))
        .build();
      await repo.save(scoped);

      await useCase.execute({ id: scoped.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

      expect(await repo.findById(scoped.id, TENANT_ID)).toBeNull();
    });

    it('lets a STAFF actor delete a tenant-wide opening with no dependents', async () => {
      const tenantWide = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withDate(futureDate(5))
        .build();
      await repo.save(tenantWide);

      await useCase.execute({ id: tenantWide.id, tenantId: TENANT_ID, actorRole: 'STAFF' });

      expect(await repo.findById(tenantWide.id, TENANT_ID)).toBeNull();
    });

    it('keeps the tenant-wide dependents rule for STAFF (409-class error, row kept)', async () => {
      const date = futureDate(5);
      const tenantWide = new ScheduleOpeningBuilder()
        .withTenantId(TENANT_ID)
        .withDate(date)
        .build();
      await repo.save(tenantWide);
      await repo.save(
        new ScheduleOpeningBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(date)
          .build(),
      );

      await expect(
        useCase.execute({ id: tenantWide.id, tenantId: TENANT_ID, actorRole: 'STAFF' }),
      ).rejects.toThrow(TenantOpeningHasResourceDependentsError);
      expect(await repo.findById(tenantWide.id, TENANT_ID)).not.toBeNull();
    });

    it.each(['STAFF', 'MANAGER'] as const)(
      'throws ScheduleOpeningNotFoundError for an unknown id (%s: 404 before 403)',
      async (actorRole) => {
        await expect(
          useCase.execute({
            id: '00000000-0000-7000-8000-000000000099',
            tenantId: TENANT_ID,
            actorRole,
          }),
        ).rejects.toThrow(ScheduleOpeningNotFoundError);
      },
    );
  });
});
