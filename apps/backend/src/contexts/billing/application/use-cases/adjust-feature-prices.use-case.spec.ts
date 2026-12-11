import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryDomainEventPublisher } from '../../../../test/infrastructure/in-memory-domain-event-publisher';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import {
  BillingAccountBuilder,
  FeaturePriceBuilder,
  FeaturePriceVersionBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import {
  PriceBatchChangedError,
  PriceCycleNotAvailableError,
  PriceNoticeTooShortError,
  PriceUnchangedError,
} from '../../domain/errors/feature-price-change.errors';
import { PriceChangeApplierService } from '../services/price-change-applier.service';
import {
  AdjustFeaturePricesUseCase,
  type AdjustFeaturePricesPreviewInput,
} from './adjust-feature-prices.use-case';

// 15:00 UTC is 12:00 in São Paulo: the country's "today" is 2026-12-11.
const NOW = new Date('2026-12-11T15:00:00.000Z');

const previewInput = (
  overrides: Partial<AdjustFeaturePricesPreviewInput> = {},
): AdjustFeaturePricesPreviewInput => ({
  countryCode: 'BR',
  percent: 10,
  roundToMinor: 1,
  effectiveFrom: '2027-02-01',
  operator: 'Ana Souza',
  reason: 'annual adjustment',
  correlationId: 'corr-1',
  ...overrides,
});

describe('AdjustFeaturePricesUseCase', () => {
  let prices: InMemoryFeaturePriceRepository;
  let subscriptions: InMemorySubscriptionRepository;
  let accounts: InMemoryBillingAccountRepository;
  let outbox: InMemoryOutboxPublisher;
  let publisher: InMemoryDomainEventPublisher;
  let txManager: InMemoryTransactionManager;
  let clock: AdvanceableClock;
  let useCase: AdjustFeaturePricesUseCase;

  const seedPrice = (id: string, featureKey: 'HOTSITE' | 'BOOKING', amount: number) => {
    const price = new FeaturePriceBuilder()
      .withId(id)
      .withFeatureKey(featureKey)
      .withVersions([
        new FeaturePriceVersionBuilder()
          .withAmountMinor(amount)
          .withEffectiveFrom('2026-01-01')
          .build(),
      ])
      .build();
    prices.seed(price);
    return price;
  };

  const seedTenant = async (featureKey: 'HOTSITE' | 'BOOKING', email?: string) => {
    const subscription = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withAnchorDay(15)
      .withCurrentPeriod(new Date('2026-12-15T03:00:00.000Z'), new Date('2027-01-15T02:59:59.000Z'))
      .withItems([new SubscriptionItemBuilder().withFeatureKey(featureKey).build()])
      .build();
    await subscriptions.save(subscription);
    if (email) {
      await accounts.save(
        new BillingAccountBuilder()
          .withTenantId(subscription.tenantId)
          .withBillingEmail(email)
          .build(),
      );
    }
    return subscription;
  };

  beforeEach(() => {
    clock = new AdvanceableClock(NOW);
    txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    publisher = new InMemoryDomainEventPublisher(outbox, outbox);
    prices = new InMemoryFeaturePriceRepository();
    subscriptions = new InMemorySubscriptionRepository(outbox);
    accounts = new InMemoryBillingAccountRepository();
    const applier = new PriceChangeApplierService(
      subscriptions,
      accounts,
      new InMemoryChargeRepository(),
      publisher,
    );
    useCase = new AdjustFeaturePricesUseCase(prices, subscriptions, txManager, clock, applier);
  });

  describe('preview (the dry run)', () => {
    it('shows the new amounts, the unchanged prices, the reach and the hash, and saves and sends nothing', async () => {
      seedPrice('a', 'BOOKING', 9900);
      seedPrice('b', 'HOTSITE', 4900);
      await seedTenant('BOOKING');
      await seedTenant('BOOKING');

      const result = await useCase.preview(previewInput());

      expect(
        result.batchPreview.map((c) => [c.featureKey, c.oldAmountMinor, c.newAmountMinor]),
      ).toEqual([
        ['BOOKING', 9900, 10890],
        ['HOTSITE', 4900, 5390],
      ]);
      expect(result.affectedTenants).toBe(2);
      expect(result.sampleTenantTotals).toHaveLength(2);
      expect(result.sampleTenantTotals[0]).toMatchObject({
        oldTotalMinor: 9900,
        newTotalMinor: 10890,
      });
      expect(result.minNoticeDays).toBe(40);
      expect(result.previewHash).toMatch(/^[0-9a-f]{64}$/);
      expect(prices.saved).toEqual([]);
      expect(prices.lockedReads).toEqual([]);
      expect(outbox.published).toEqual([]);
    });

    it('caps the sample of tenants at five whatever the reach', async () => {
      seedPrice('a', 'BOOKING', 9900);
      for (let i = 0; i < 7; i++) await seedTenant('BOOKING');

      const result = await useCase.preview(previewInput());

      expect(result.affectedTenants).toBe(7);
      expect(result.sampleTenantTotals).toHaveLength(5);
    });

    it('lists a price that rounds to its own amount as unchanged and refuses when nothing changes', async () => {
      seedPrice('a', 'BOOKING', 1999);

      await expect(useCase.preview(previewInput({ percent: 0.01 }))).rejects.toBeInstanceOf(
        PriceUnchangedError,
      );
    });

    it('refuses an increase with less than 40 days of notice, and says how many are needed', async () => {
      seedPrice('a', 'BOOKING', 9900);

      await expect(
        useCase.preview(previewInput({ effectiveFrom: '2027-01-19' })),
      ).rejects.toMatchObject({
        minNoticeDays: 40,
      });
      await expect(
        useCase.preview(previewInput({ effectiveFrom: '2027-01-20' })),
      ).resolves.toBeDefined();
    });

    it('accepts a decrease from tomorrow and refuses one dated today', async () => {
      seedPrice('a', 'BOOKING', 9900);

      await expect(
        useCase.preview(previewInput({ percent: -10, effectiveFrom: '2026-12-11' })),
      ).rejects.toBeInstanceOf(PriceNoticeTooShortError);
      await expect(
        useCase.preview(previewInput({ percent: -10, effectiveFrom: '2026-12-12' })),
      ).resolves.toMatchObject({ minNoticeDays: 1 });
    });

    it('refuses a cycle that is not sold yet', async () => {
      await expect(useCase.preview(previewInput({ cycles: ['ANNUAL'] }))).rejects.toBeInstanceOf(
        PriceCycleNotAvailableError,
      );
    });
  });

  describe('execute', () => {
    const apply = async (overrides: Partial<AdjustFeaturePricesPreviewInput> = {}) => {
      const { previewHash } = await useCase.preview(previewInput(overrides));
      return useCase.execute({ ...previewInput(overrides), expectedPreviewHash: previewHash });
    };

    it('writes one dated version per changed price under one batch id, announced at the apply instant', async () => {
      const booking = seedPrice('a', 'BOOKING', 9900);
      seedPrice('b', 'HOTSITE', 4900);

      const result = await apply();

      expect(result).toMatchObject({ versions: 2, announced: true });
      expect(prices.saved).toHaveLength(2);
      const created = booking.versions.filter((v) => v.supersededAt === null && v.batchId !== null);
      expect(created).toHaveLength(1);
      expect(created[0]).toMatchObject({
        batchId: result.batchId,
        createdBy: 'Ana Souza',
        reason: 'annual adjustment',
      });
      expect(created[0]!.effectiveFrom.value).toBe('2027-02-01');
      expect(created[0]!.amount.amountMinor).toBe(10890);
      expect(created[0]!.announcedAt?.getTime()).toBe(NOW.getTime());
    });

    it('takes the B-P1 row lock before it reads anything it decides on', async () => {
      seedPrice('a', 'BOOKING', 9900);

      await apply();

      expect(prices.lockedReads).toEqual([{ countryCode: 'BR', ids: undefined }]);
    });

    it('announces to each affected tenant alone, with its own totals, features and billing email', async () => {
      seedPrice('a', 'BOOKING', 9900);
      seedPrice('b', 'HOTSITE', 4900);
      const booking = await seedTenant('BOOKING', 'booking@example.test');
      const hotsite = await seedTenant('HOTSITE');

      const result = await apply();

      expect(result.affectedTenants).toBe(2);
      expect(publisher.publishPendingManyCallCount).toBeGreaterThan(0);
      const byTenant = new Map(outbox.published.map((e) => [e.tenantId, e]));
      expect(byTenant.get(booking.tenantId)).toMatchObject({
        eventName: 'SubscriptionPriceChangeAnnounced',
        correlationId: 'corr-1',
        data: {
          newMonthlyTotalMinor: 10890,
          recipientEmail: 'booking@example.test',
          changes: [expect.objectContaining({ featureKey: 'BOOKING' })],
        },
      });
      expect(byTenant.get(hotsite.tenantId)).toMatchObject({
        data: {
          newMonthlyTotalMinor: 5390,
          recipientEmail: null,
          changes: [expect.objectContaining({ featureKey: 'HOTSITE' })],
        },
      });
      expect(new Set(outbox.published.map((e) => (e.data as { batchId: string }).batchId))).toEqual(
        new Set([result.batchId]),
      );
    });

    it('tells no exempt, suspended or other-country tenant', async () => {
      seedPrice('a', 'BOOKING', 9900);
      const item = () => [new SubscriptionItemBuilder().withFeatureKey('BOOKING').build()];
      await subscriptions.save(
        new SubscriptionBuilder().withExempt(true).withItems(item()).build(),
      );
      await subscriptions.save(
        new SubscriptionBuilder()
          .withStatus('SUSPENDED')
          .withSuspension('OPERATOR', new Date())
          .withItems(item())
          .build(),
      );
      await subscriptions.save(
        new SubscriptionBuilder().withCountryCode('US').withItems(item()).build(),
      );
      const told = await seedTenant('BOOKING');

      const result = await apply();

      expect(result.affectedTenants).toBe(1);
      expect(outbox.published.map((e) => e.tenantId)).toEqual([told.tenantId]);
    });

    it('writes the versions even when no tenant is affected', async () => {
      seedPrice('a', 'BOOKING', 9900);

      const result = await apply();

      expect(result).toMatchObject({ versions: 1, affectedTenants: 0 });
      expect(outbox.published).toEqual([]);
    });

    it('replaces the pending version a second apply supersedes', async () => {
      const booking = seedPrice('a', 'BOOKING', 9900);
      await apply();

      await apply({ percent: 20, effectiveFrom: '2027-03-01' });

      const live = booking.versions.filter((v) => v.supersededAt === null);
      expect(live.map((v) => [v.effectiveFrom.value, v.amount.amountMinor])).toEqual([
        ['2026-01-01', 9900],
        ['2027-03-01', 11880],
      ]);
    });

    it('refuses the apply when the prices moved since the dry run, and changes nothing', async () => {
      const booking = seedPrice('a', 'BOOKING', 9900);
      const { previewHash } = await useCase.preview(previewInput());
      booking.scheduleVersion(
        new FeaturePriceVersionBuilder()
          .withAmountMinor(12000)
          .withEffectiveFrom('2027-03-01')
          .build(),
        CalendarDate.create('2026-12-11'),
        NOW,
      );
      booking.takeChanges();

      await expect(
        useCase.execute({ ...previewInput(), expectedPreviewHash: previewHash }),
      ).rejects.toBeInstanceOf(PriceBatchChangedError);

      expect(prices.saved).toEqual([]);
      expect(outbox.published).toEqual([]);
    });

    it('refuses a hash that is not the dry run’s even when nothing moved', async () => {
      seedPrice('a', 'BOOKING', 9900);

      await expect(
        useCase.execute({ ...previewInput(), expectedPreviewHash: 'f'.repeat(64) }),
      ).rejects.toBeInstanceOf(PriceBatchChangedError);
    });

    it('measures the notice at commit: a fan-out that crosses local midnight is refused', async () => {
      seedPrice('a', 'BOOKING', 9900);
      await seedTenant('BOOKING');
      const { previewHash } = await useCase.preview(previewInput({ effectiveFrom: '2027-01-20' }));
      const save = prices.save.bind(prices);
      jest.spyOn(prices, 'save').mockImplementation((price) => {
        clock.setTo(new Date('2026-12-12T04:00:00.000Z'));
        return save(price);
      });

      await expect(
        useCase.execute({
          ...previewInput({ effectiveFrom: '2027-01-20' }),
          expectedPreviewHash: previewHash,
        }),
      ).rejects.toBeInstanceOf(PriceNoticeTooShortError);
    });

    it('enforces the notice rule on the apply too', async () => {
      seedPrice('a', 'BOOKING', 9900);
      const { previewHash } = await useCase.preview(previewInput());

      await expect(
        useCase.execute({
          ...previewInput({ effectiveFrom: '2027-01-01' }),
          expectedPreviewHash: previewHash,
        }),
      ).rejects.toBeDefined();
      expect(prices.saved).toEqual([]);
    });

    it('runs in one transaction and lets a failed save propagate so nothing commits', async () => {
      seedPrice('a', 'BOOKING', 9900);
      await seedTenant('BOOKING');
      const { previewHash } = await useCase.preview(previewInput());
      prices.failNextSave(new Error('boom'));

      await expect(
        useCase.execute({ ...previewInput(), expectedPreviewHash: previewHash }),
      ).rejects.toThrow('boom');

      expect(txManager.runCallCount).toBe(1);
      expect(outbox.published).toEqual([]);
    });

    it('keeps the apply inside the transaction for the announcements', async () => {
      seedPrice('a', 'BOOKING', 9900);
      await seedTenant('BOOKING');
      let insideTransaction = false;
      const original = outbox.publishMany.bind(outbox);
      outbox.publishMany = async (events) => {
        insideTransaction = txManager.isInTransaction;
        return original(events);
      };

      await apply();

      expect(insideTransaction).toBe(true);
    });
  });
});
