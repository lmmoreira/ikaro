import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryDomainEventPublisher } from '../../../../test/infrastructure/in-memory-domain-event-publisher';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import {
  FeaturePriceBuilder,
  FeaturePriceVersionBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { NoPriceForCountryError } from '../../domain/errors/billing-domain.error';
import {
  PriceNoticeTooShortError,
  PriceUnchangedError,
} from '../../domain/errors/feature-price-change.errors';
import { PriceChangeApplierService } from '../services/price-change-applier.service';
import {
  ScheduleFeaturePriceVersionUseCase,
  type ScheduleFeaturePriceVersionUseCaseInput,
} from './schedule-feature-price-version.use-case';

const NOW = new Date('2026-12-11T15:00:00.000Z');

const input = (
  overrides: Partial<ScheduleFeaturePriceVersionUseCaseInput> = {},
): ScheduleFeaturePriceVersionUseCaseInput => ({
  featureKey: 'HOTSITE',
  countryCode: 'BR',
  tier: 'STANDARD',
  amountMinor: 5200,
  effectiveFrom: '2027-02-01',
  operator: 'Ana Souza',
  reason: 'correction',
  correlationId: 'corr-1',
  ...overrides,
});

describe('ScheduleFeaturePriceVersionUseCase', () => {
  let prices: InMemoryFeaturePriceRepository;
  let subscriptions: InMemorySubscriptionRepository;
  let outbox: InMemoryOutboxPublisher;
  let txManager: InMemoryTransactionManager;
  let clock: AdvanceableClock;
  let useCase: ScheduleFeaturePriceVersionUseCase;

  beforeEach(() => {
    clock = new AdvanceableClock(NOW);
    txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    prices = new InMemoryFeaturePriceRepository();
    subscriptions = new InMemorySubscriptionRepository(outbox);
    const applier = new PriceChangeApplierService(
      subscriptions,
      new InMemoryBillingAccountRepository(),
      new InMemoryChargeRepository(),
      new InMemoryDomainEventPublisher(outbox, outbox),
    );
    useCase = new ScheduleFeaturePriceVersionUseCase(prices, txManager, clock, applier);
    prices.seed(
      new FeaturePriceBuilder()
        .withFeatureKey('HOTSITE')
        .withVersions([
          new FeaturePriceVersionBuilder()
            .withAmountMinor(4900)
            .withEffectiveFrom('2026-01-01')
            .build(),
        ])
        .build(),
    );
  });

  const seedTenant = async () => {
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withItems([new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build()])
      .build();
    await subscriptions.save(subscription);
    return subscription;
  };

  it('previews the reach and the notice without saving or sending anything', async () => {
    await seedTenant();

    const result = await useCase.preview(input());

    expect(result).toEqual({
      affectedTenants: 1,
      currency: 'BRL',
      oldAmountMinor: 4900,
      newAmountMinor: 5200,
      minNoticeDays: 40,
      effectiveFrom: '2027-02-01',
    });
    expect(prices.saved).toEqual([]);
    expect(prices.lockedReads).toEqual([]);
    expect(outbox.published).toEqual([]);
  });

  it('schedules the version, with no batch id, and tells the tenant that holds the feature', async () => {
    const tenant = await seedTenant();

    const result = await useCase.execute(input());

    expect(result).toMatchObject({ affectedTenants: 1, announced: true });
    expect(prices.lockedReads).toEqual([{ countryCode: 'BR', ids: undefined }]);
    const [saved] = prices.saved;
    const version = saved!.versions.find((v) => v.id === result.versionId);
    expect(version).toMatchObject({ batchId: null, createdBy: 'Ana Souza', reason: 'correction' });
    expect(version?.announcedAt?.getTime()).toBe(NOW.getTime());
    expect(outbox.published).toHaveLength(1);
    expect(outbox.published[0]).toMatchObject({
      tenantId: tenant.tenantId,
      data: { batchId: null, newMonthlyTotalMinor: 5200 },
    });
  });

  it('measures the notice at commit: a fan-out that crosses local midnight is refused', async () => {
    await seedTenant();
    const save = prices.save.bind(prices);
    jest.spyOn(prices, 'save').mockImplementation((price) => {
      clock.setTo(new Date('2026-12-12T04:00:00.000Z'));
      return save(price);
    });

    await expect(useCase.execute(input({ effectiveFrom: '2027-01-20' }))).rejects.toBeInstanceOf(
      PriceNoticeTooShortError,
    );
  });

  it('supersedes the pending version it replaces', async () => {
    await useCase.execute(input({ amountMinor: 5000, effectiveFrom: '2027-02-01' }));

    await useCase.execute(input({ amountMinor: 5300, effectiveFrom: '2027-03-01' }));

    const live = prices.saved[0]!.versions.filter((v) => v.supersededAt === null);
    expect(live.map((v) => [v.effectiveFrom.value, v.amount.amountMinor])).toEqual([
      ['2026-01-01', 4900],
      ['2027-03-01', 5300],
    ]);
  });

  it('refuses an amount equal to the one in force', async () => {
    await expect(useCase.execute(input({ amountMinor: 4900 }))).rejects.toBeInstanceOf(
      PriceUnchangedError,
    );
    expect(prices.saved).toEqual([]);
  });

  it('refuses an unknown price', async () => {
    await expect(useCase.execute(input({ featureKey: 'CHATBOT' }))).rejects.toBeInstanceOf(
      NoPriceForCountryError,
    );
  });

  it('applies the same notice rule: 40 days for an increase, tomorrow for a decrease', async () => {
    await expect(useCase.execute(input({ effectiveFrom: '2027-01-19' }))).rejects.toBeInstanceOf(
      PriceNoticeTooShortError,
    );
    await expect(
      useCase.execute(input({ amountMinor: 4000, effectiveFrom: '2026-12-11' })),
    ).rejects.toBeInstanceOf(PriceNoticeTooShortError);
    await expect(
      useCase.execute(input({ amountMinor: 4000, effectiveFrom: '2026-12-12' })),
    ).resolves.toBeDefined();
  });

  it('commits nothing when the save fails', async () => {
    await seedTenant();
    prices.failNextSave(new Error('boom'));

    await expect(useCase.execute(input())).rejects.toThrow('boom');

    expect(outbox.published).toEqual([]);
  });
});
