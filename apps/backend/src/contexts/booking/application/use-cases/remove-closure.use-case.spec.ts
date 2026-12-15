import { futureDate } from '../../../../test/utils/date-helpers';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { ScheduleClosureBuilder } from '../../../../test/builders/booking/index';
import {
  ResourceScopedScheduleRemovalForbiddenError,
  ScheduleClosureNotFoundError,
} from '../../domain/errors/booking-domain.error';
import { RemoveClosureUseCase } from './remove-closure.use-case';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';
const OTHER_TENANT = '99999999-0000-7000-8000-000000000099';
const RESOURCE_ID = '00000000-0000-7000-8000-000000000003';

describe('RemoveClosureUseCase', () => {
  let repo: InMemoryScheduleClosureRepository;
  let useCase: RemoveClosureUseCase;

  beforeEach(() => {
    repo = new InMemoryScheduleClosureRepository();
    useCase = new RemoveClosureUseCase(repo, new InMemoryTenantAdmittedTransaction());
  });

  it('deletes an existing closure', async () => {
    const closure = new ScheduleClosureBuilder()
      .withTenantId(TENANT_ID)
      .withDate(futureDate(5))
      .build();
    await repo.save(closure);

    await useCase.execute({ id: closure.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

    expect(await repo.findById(closure.id, TENANT_ID)).toBeNull();
  });

  it.each(['STAFF', 'MANAGER'] as const)(
    'throws ScheduleClosureNotFoundError when closure does not exist (%s: 404 before 403)',
    async (actorRole) => {
      await expect(
        useCase.execute({
          id: '00000000-0000-7000-8000-000000000099',
          tenantId: TENANT_ID,
          actorRole,
        }),
      ).rejects.toThrow(ScheduleClosureNotFoundError);
    },
  );

  it('throws ScheduleClosureNotFoundError for a closure belonging to another tenant', async () => {
    const closure = new ScheduleClosureBuilder()
      .withTenantId(OTHER_TENANT)
      .withDate(futureDate(5))
      .build();
    await repo.save(closure);

    await expect(
      useCase.execute({ id: closure.id, tenantId: TENANT_ID, actorRole: 'STAFF' }),
    ).rejects.toThrow(ScheduleClosureNotFoundError);
  });

  describe('resource-scoped closure (UC-010b, MANAGER-only like create)', () => {
    it('NEVER deletes a resource-scoped closure for a STAFF actor, and rejects with the forbidden error', async () => {
      const closure = new ScheduleClosureBuilder()
        .withTenantId(TENANT_ID)
        .withResourceId(RESOURCE_ID)
        .withDate(futureDate(5))
        .build();
      await repo.save(closure);
      const deleteSpy = jest.spyOn(repo, 'delete');

      await expect(
        useCase.execute({ id: closure.id, tenantId: TENANT_ID, actorRole: 'STAFF' }),
      ).rejects.toThrow(ResourceScopedScheduleRemovalForbiddenError);

      expect(deleteSpy).not.toHaveBeenCalled();
      expect(await repo.findById(closure.id, TENANT_ID)).not.toBeNull();
    });

    it('lets a MANAGER delete a resource-scoped closure', async () => {
      const closure = new ScheduleClosureBuilder()
        .withTenantId(TENANT_ID)
        .withResourceId(RESOURCE_ID)
        .withDate(futureDate(5))
        .build();
      await repo.save(closure);

      await useCase.execute({ id: closure.id, tenantId: TENANT_ID, actorRole: 'MANAGER' });

      expect(await repo.findById(closure.id, TENANT_ID)).toBeNull();
    });

    it('lets a STAFF actor delete a tenant-wide closure', async () => {
      const closure = new ScheduleClosureBuilder()
        .withTenantId(TENANT_ID)
        .withDate(futureDate(5))
        .build();
      await repo.save(closure);

      await useCase.execute({ id: closure.id, tenantId: TENANT_ID, actorRole: 'STAFF' });

      expect(await repo.findById(closure.id, TENANT_ID)).toBeNull();
    });
  });
});
