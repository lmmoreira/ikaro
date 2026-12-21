import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { ScheduleClosureBuilder } from '../../../../test/builders/booking/index';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { ListClosuresUseCase } from './list-closures.use-case';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';
const OTHER_TENANT = '99999999-0000-7000-8000-000000000099';

// A closure cannot be created for a past date, so every date is computed from today.
const day = (offset: number): string => addDaysUTC(todayUTC(), offset);

describe('ListClosuresUseCase', () => {
  let repo: InMemoryScheduleClosureRepository;
  let useCase: ListClosuresUseCase;

  beforeEach(() => {
    repo = new InMemoryScheduleClosureRepository();
    useCase = new ListClosuresUseCase(repo);
  });

  it('returns closures in the requested date range sorted by date', async () => {
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(day(10)).build());
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(day(5)).build());

    const { items } = await useCase.execute({
      from: day(1),
      to: day(30),
      tenantId: TENANT_ID,
    });

    expect(items).toHaveLength(2);
    expect(items[0].date).toBe(day(5));
    expect(items[1].date).toBe(day(10));
  });

  it('returns empty list when no closures in range', async () => {
    const { items } = await useCase.execute({
      from: day(40),
      to: day(60),
      tenantId: TENANT_ID,
    });
    expect(items).toHaveLength(0);
  });

  it('does not return closures outside the date range', async () => {
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(day(10)).build());

    const { items } = await useCase.execute({
      from: day(40),
      to: day(60),
      tenantId: TENANT_ID,
    });
    expect(items).toHaveLength(0);
  });

  it('does not return closures from another tenant', async () => {
    await repo.save(
      new ScheduleClosureBuilder().withTenantId(OTHER_TENANT).withDate(day(10)).build(),
    );

    const { items } = await useCase.execute({
      from: day(1),
      to: day(30),
      tenantId: TENANT_ID,
    });
    expect(items).toHaveLength(0);
  });

  it('serializes startTime/endTime as strings when partial closure', async () => {
    await repo.save(
      new ScheduleClosureBuilder()
        .withTenantId(TENANT_ID)
        .withDate(day(10))
        .withStartTime('10:00')
        .withEndTime('12:00')
        .build(),
    );

    const { items } = await useCase.execute({
      from: day(1),
      to: day(30),
      tenantId: TENANT_ID,
    });
    expect(items[0].startTime).toBe('10:00');
    expect(items[0].endTime).toBe('12:00');
  });

  it('serializes startTime/endTime as null for full-day closure', async () => {
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(day(10)).build());

    const { items } = await useCase.execute({
      from: day(1),
      to: day(30),
      tenantId: TENANT_ID,
    });
    expect(items[0].startTime).toBeNull();
    expect(items[0].endTime).toBeNull();
  });

  describe('resourceId (M21 Cluster 1)', () => {
    const RESOURCE_ID = '00000000-0000-7000-8000-000000000003';

    it('omitting resourceId returns only tenant-wide closures', async () => {
      await repo.save(
        new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(day(10)).build(),
      );
      await repo.save(
        new ScheduleClosureBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(day(10))
          .build(),
      );

      const { items } = await useCase.execute({
        from: day(1),
        to: day(30),
        tenantId: TENANT_ID,
      });

      expect(items).toHaveLength(1);
      expect(items[0].resourceId).toBeNull();
    });

    it("providing resourceId returns only that resource's closures", async () => {
      await repo.save(
        new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(day(10)).build(),
      );
      await repo.save(
        new ScheduleClosureBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(day(11))
          .build(),
      );

      const { items } = await useCase.execute({
        from: day(1),
        to: day(30),
        tenantId: TENANT_ID,
        resourceId: RESOURCE_ID,
      });

      expect(items).toHaveLength(1);
      expect(items[0].resourceId).toBe(RESOURCE_ID);
    });
  });
});
