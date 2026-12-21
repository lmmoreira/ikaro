import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { ScheduleClosureBuilder } from '../../../../test/builders/booking/index';
import { futureDate } from '../../../../test/utils/date-helpers';
import { ListClosuresUseCase } from './list-closures.use-case';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';
const OTHER_TENANT = '99999999-0000-7000-8000-000000000099';

// A closure cannot be in the past, so every date is computed from today, never a calendar literal.
const EARLY = futureDate(10);
const LATE = futureDate(15);
const LATER = futureDate(16);
const RANGE_FROM = futureDate(1);
const RANGE_TO = futureDate(30);
const OUTSIDE_FROM = futureDate(40);
const OUTSIDE_TO = futureDate(50);

describe('ListClosuresUseCase', () => {
  let repo: InMemoryScheduleClosureRepository;
  let useCase: ListClosuresUseCase;

  beforeEach(() => {
    repo = new InMemoryScheduleClosureRepository();
    useCase = new ListClosuresUseCase(repo);
  });

  it('returns closures in the requested date range sorted by date', async () => {
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(LATE).build());
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(EARLY).build());

    const { items } = await useCase.execute({
      from: RANGE_FROM,
      to: RANGE_TO,
      tenantId: TENANT_ID,
    });

    expect(items).toHaveLength(2);
    expect(items[0].date).toBe(EARLY);
    expect(items[1].date).toBe(LATE);
  });

  it('returns empty list when no closures in range', async () => {
    const { items } = await useCase.execute({
      from: OUTSIDE_FROM,
      to: OUTSIDE_TO,
      tenantId: TENANT_ID,
    });
    expect(items).toHaveLength(0);
  });

  it('does not return closures outside the date range', async () => {
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(LATE).build());

    const { items } = await useCase.execute({
      from: OUTSIDE_FROM,
      to: OUTSIDE_TO,
      tenantId: TENANT_ID,
    });
    expect(items).toHaveLength(0);
  });

  it('does not return closures from another tenant', async () => {
    await repo.save(new ScheduleClosureBuilder().withTenantId(OTHER_TENANT).withDate(LATE).build());

    const { items } = await useCase.execute({
      from: RANGE_FROM,
      to: RANGE_TO,
      tenantId: TENANT_ID,
    });
    expect(items).toHaveLength(0);
  });

  it('serializes startTime/endTime as strings when partial closure', async () => {
    await repo.save(
      new ScheduleClosureBuilder()
        .withTenantId(TENANT_ID)
        .withDate(LATE)
        .withStartTime('10:00')
        .withEndTime('12:00')
        .build(),
    );

    const { items } = await useCase.execute({
      from: RANGE_FROM,
      to: RANGE_TO,
      tenantId: TENANT_ID,
    });
    expect(items[0].startTime).toBe('10:00');
    expect(items[0].endTime).toBe('12:00');
  });

  it('serializes startTime/endTime as null for full-day closure', async () => {
    await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(LATE).build());

    const { items } = await useCase.execute({
      from: RANGE_FROM,
      to: RANGE_TO,
      tenantId: TENANT_ID,
    });
    expect(items[0].startTime).toBeNull();
    expect(items[0].endTime).toBeNull();
  });

  describe('resourceId (M21 Cluster 1)', () => {
    const RESOURCE_ID = '00000000-0000-7000-8000-000000000003';

    it('omitting resourceId returns only tenant-wide closures', async () => {
      await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(LATE).build());
      await repo.save(
        new ScheduleClosureBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(LATE)
          .build(),
      );

      const { items } = await useCase.execute({
        from: RANGE_FROM,
        to: RANGE_TO,
        tenantId: TENANT_ID,
      });

      expect(items).toHaveLength(1);
      expect(items[0].resourceId).toBeNull();
    });

    it("providing resourceId returns only that resource's closures", async () => {
      await repo.save(new ScheduleClosureBuilder().withTenantId(TENANT_ID).withDate(LATE).build());
      await repo.save(
        new ScheduleClosureBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(LATER)
          .build(),
      );

      const { items } = await useCase.execute({
        from: RANGE_FROM,
        to: RANGE_TO,
        tenantId: TENANT_ID,
        resourceId: RESOURCE_ID,
      });

      expect(items).toHaveLength(1);
      expect(items[0].resourceId).toBe(RESOURCE_ID);
    });
  });
});
