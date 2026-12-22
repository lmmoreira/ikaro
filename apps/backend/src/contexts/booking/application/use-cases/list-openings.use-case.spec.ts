import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { ScheduleOpeningBuilder } from '../../../../test/builders/booking/index';
import { futureDate, pastDate } from '../../../../test/utils/date-helpers';
import { ListOpeningsUseCase } from './list-openings.use-case';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';

// An opening cannot be created for a past date, so every date is computed from the clock the
// aggregate reads, once per test, and the fixtures and the assertions share those values. The range is
// wide enough to hold both openings whatever day the suite runs.

describe('ListOpeningsUseCase', () => {
  let repo: InMemoryScheduleOpeningRepository;
  let useCase: ListOpeningsUseCase;
  let sooner: string;
  let later: string;
  let range: { from: string; to: string };

  beforeEach(() => {
    sooner = futureDate(3);
    later = futureDate(10);
    range = { from: futureDate(1), to: futureDate(30) };
    repo = new InMemoryScheduleOpeningRepository();
    useCase = new ListOpeningsUseCase(repo);
  });

  it('returns items within the requested date range', async () => {
    await repo.save(new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(later).build());
    await repo.save(new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(sooner).build());

    const result = await useCase.execute({
      ...range,
      tenantId: TENANT_ID,
    });

    expect(result.items).toHaveLength(2);
    expect(result.items[0].date).toBe(sooner);
    expect(result.items[1].date).toBe(later);
  });

  it('returns empty list when no openings in range', async () => {
    const result = await useCase.execute({
      from: pastDate(60),
      to: pastDate(30),
      tenantId: TENANT_ID,
    });
    expect(result.items).toHaveLength(0);
  });

  it('excludes openings from other tenants', async () => {
    await repo.save(
      new ScheduleOpeningBuilder()
        .withTenantId('00000000-0000-7000-8000-000000000099')
        .withDate(later)
        .build(),
    );

    const result = await useCase.execute({
      ...range,
      tenantId: TENANT_ID,
    });
    expect(result.items).toHaveLength(0);
  });

  describe('resourceId (M21 Cluster 1)', () => {
    const RESOURCE_ID = '00000000-0000-7000-8000-000000000003';

    it('omitting resourceId returns only tenant-wide openings', async () => {
      await repo.save(new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(later).build());
      await repo.save(
        new ScheduleOpeningBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(later)
          .build(),
      );

      const result = await useCase.execute({
        ...range,
        tenantId: TENANT_ID,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].resourceId).toBeNull();
    });

    it("providing resourceId returns only that resource's openings", async () => {
      await repo.save(new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(later).build());
      await repo.save(
        new ScheduleOpeningBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(sooner)
          .build(),
      );

      const result = await useCase.execute({
        ...range,
        tenantId: TENANT_ID,
        resourceId: RESOURCE_ID,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].resourceId).toBe(RESOURCE_ID);
    });
  });
});
