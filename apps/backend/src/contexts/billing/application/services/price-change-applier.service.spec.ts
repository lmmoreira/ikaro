import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import {
  FeaturePriceBuilder,
  FeaturePriceVersionBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import { InMemoryDomainEventPublisher } from '../../../../test/infrastructure/in-memory-domain-event-publisher';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { BILLING_JOB_PAGE_SIZE } from '../../domain/billing-constants';
import { MinorAmount } from '../../domain/value-objects/minor-amount.vo';
import type { PricedChange } from '../helpers/price-adjustment.helper';
import {
  PRICE_CHANGE_SAMPLE_SIZE,
  PriceChangeApplierService,
  type PriceChangeBatch,
} from './price-change-applier.service';

const NOW = new Date('2026-12-11T15:00:00.000Z');
const TODAY = CalendarDate.create('2026-12-11');
const BR = CountryCode.create('BR');

const batch = (effectiveFrom = '2027-02-01'): PriceChangeBatch => ({
  countryCode: BR,
  effectiveFrom: CalendarDate.create(effectiveFrom),
  today: TODAY,
  correlationId: 'corr-1',
  batchId: 'batch-1',
  operator: 'Ana Souza',
  reason: 'annual',
  now: NOW,
});

describe('PriceChangeApplierService', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let outbox: InMemoryOutboxPublisher;
  let publisher: InMemoryDomainEventPublisher;
  let service: PriceChangeApplierService;

  const price = new FeaturePriceBuilder()
    .withFeatureKey('HOTSITE')
    .withVersions([
      new FeaturePriceVersionBuilder()
        .withAmountMinor(4900)
        .withEffectiveFrom('2026-01-01')
        .build(),
    ])
    .build();
  const change = (): PricedChange => ({
    price,
    oldAmount: MinorAmount.create(4900, 'BRL'),
    newAmount: MinorAmount.create(5390, 'BRL'),
  });

  const seedTenants = async (count: number) => {
    for (let i = 0; i < count; i++) {
      await subscriptions.save(
        new SubscriptionBuilder()
          .withStatus('ACTIVE')
          .withItems([new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build()])
          .build(),
      );
    }
  };

  beforeEach(() => {
    const tx = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(tx);
    publisher = new InMemoryDomainEventPublisher(outbox, outbox);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    service = new PriceChangeApplierService(
      subscriptions,
      new InMemoryBillingAccountRepository(),
      new InMemoryChargeRepository(),
      publisher,
    );
  });

  describe('announce', () => {
    it('sends every affected tenant exactly one event, across more than one page', async () => {
      await seedTenants(BILLING_JOB_PAGE_SIZE + 3);

      const told = await service.announce(batch(), [change()], [price]);

      expect(told).toBe(BILLING_JOB_PAGE_SIZE + 3);
      expect(outbox.published).toHaveLength(BILLING_JOB_PAGE_SIZE + 3);
      expect(new Set(outbox.published.map((e) => e.tenantId)).size).toBe(BILLING_JOB_PAGE_SIZE + 3);
      expect(outbox.publishManyBatches.map((b) => b.length)).toEqual([BILLING_JOB_PAGE_SIZE, 3]);
    });

    it('stops at an exact page boundary without an extra empty publish', async () => {
      await seedTenants(BILLING_JOB_PAGE_SIZE);

      const told = await service.announce(batch(), [change()], [price]);

      expect(told).toBe(BILLING_JOB_PAGE_SIZE);
      expect(outbox.publishManyBatches).toHaveLength(1);
    });

    it('tells nobody and publishes nothing when no tenant holds a changed price', async () => {
      await subscriptions.save(
        new SubscriptionBuilder()
          .withStatus('ACTIVE')
          .withItems([new SubscriptionItemBuilder().withFeatureKey('LOYALTY').build()])
          .build(),
      );

      expect(await service.announce(batch(), [change()], [price])).toBe(0);
      expect(outbox.published).toEqual([]);
    });

    it('aborts on a failed page instead of skipping it, so the caller rolls back', async () => {
      await seedTenants(2);
      const failing = new InMemoryDomainEventPublisher(outbox);
      const broken = new PriceChangeApplierService(
        subscriptions,
        new InMemoryBillingAccountRepository(),
        new InMemoryChargeRepository(),
        failing,
      );

      await expect(broken.announce(batch(), [change()], [price])).rejects.toThrow(
        'needs a bulk publisher',
      );
    });
  });

  describe('impactOf (the dry run)', () => {
    it('counts every affected tenant, samples at most five and publishes nothing', async () => {
      await seedTenants(PRICE_CHANGE_SAMPLE_SIZE + 4);

      const impact = await service.impactOf(batch(), [change()], [price]);

      expect(impact.affectedTenants).toBe(PRICE_CHANGE_SAMPLE_SIZE + 4);
      expect(impact.sampleTenantTotals).toHaveLength(PRICE_CHANGE_SAMPLE_SIZE);
      expect(impact.sampleTenantTotals[0]).toMatchObject({
        oldTotalMinor: 4900,
        newTotalMinor: 5390,
      });
      expect(outbox.published).toEqual([]);
      expect(publisher.publishPendingManyCallCount).toBe(0);
    });
  });

  describe('scheduleVersions', () => {
    it('stamps each version with the batch’s apply instant, operator, reason and batch id', () => {
      const [scheduled] = service.scheduleVersions([change()], batch());

      const version = scheduled!.price.versions.find((v) => v.id === scheduled!.versionId);
      expect(version).toMatchObject({
        createdBy: 'Ana Souza',
        reason: 'annual',
        batchId: 'batch-1',
      });
      expect(version?.announcedAt?.getTime()).toBe(NOW.getTime());
      expect(version?.amount.amountMinor).toBe(5390);
    });
  });
});
