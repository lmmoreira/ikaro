import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import { ScheduleOpeningBuilder } from '../../../../test/builders/booking/index';
import { ListOpeningsUseCase } from './list-openings.use-case';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';

// An opening cannot be dated in the past, so every date is computed from the clock the aggregate
// reads, never a calendar literal.
const dayFromNow = (days: number): string =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const RANGE_FROM = dayFromNow(1);
const RANGE_TO = dayFromNow(60);
const FIRST_DAY = dayFromNow(7);
const SECOND_DAY = dayFromNow(14);
const BEFORE_RANGE_FROM = dayFromNow(61);
const BEFORE_RANGE_TO = dayFromNow(90);

describe('ListOpeningsUseCase', () => {
  let repo: InMemoryScheduleOpeningRepository;
  let useCase: ListOpeningsUseCase;

  beforeEach(() => {
    repo = new InMemoryScheduleOpeningRepository();
    useCase = new ListOpeningsUseCase(repo);
  });

  it('returns items within the requested date range', async () => {
    await repo.save(
      new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(SECOND_DAY).build(),
    );
    await repo.save(
      new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(FIRST_DAY).build(),
    );

    const result = await useCase.execute({
      from: RANGE_FROM,
      to: RANGE_TO,
      tenantId: TENANT_ID,
    });

    expect(result.items).toHaveLength(2);
    expect(result.items[0].date).toBe(FIRST_DAY);
    expect(result.items[1].date).toBe(SECOND_DAY);
  });

  it('returns empty list when no openings in range', async () => {
    const result = await useCase.execute({
      from: BEFORE_RANGE_FROM,
      to: BEFORE_RANGE_TO,
      tenantId: TENANT_ID,
    });
    expect(result.items).toHaveLength(0);
  });

  it('excludes openings from other tenants', async () => {
    await repo.save(
      new ScheduleOpeningBuilder()
        .withTenantId('00000000-0000-7000-8000-000000000099')
        .withDate(SECOND_DAY)
        .build(),
    );

    const result = await useCase.execute({
      from: RANGE_FROM,
      to: RANGE_TO,
      tenantId: TENANT_ID,
    });
    expect(result.items).toHaveLength(0);
  });

  describe('resourceId (M21 Cluster 1)', () => {
    const RESOURCE_ID = '00000000-0000-7000-8000-000000000003';

    it('omitting resourceId returns only tenant-wide openings', async () => {
      await repo.save(
        new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(SECOND_DAY).build(),
      );
      await repo.save(
        new ScheduleOpeningBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(SECOND_DAY)
          .build(),
      );

      const result = await useCase.execute({
        from: RANGE_FROM,
        to: RANGE_TO,
        tenantId: TENANT_ID,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].resourceId).toBeNull();
    });

    it("providing resourceId returns only that resource's openings", async () => {
      await repo.save(
        new ScheduleOpeningBuilder().withTenantId(TENANT_ID).withDate(SECOND_DAY).build(),
      );
      await repo.save(
        new ScheduleOpeningBuilder()
          .withTenantId(TENANT_ID)
          .withResourceId(RESOURCE_ID)
          .withDate(FIRST_DAY)
          .build(),
      );

      const result = await useCase.execute({
        from: RANGE_FROM,
        to: RANGE_TO,
        tenantId: TENANT_ID,
        resourceId: RESOURCE_ID,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].resourceId).toBe(RESOURCE_ID);
    });
  });
});
