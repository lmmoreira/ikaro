import type { Response } from 'express';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { PlatformAdminGuard } from '../../../../shared/guards/platform-admin.guard';
import {
  FeaturePriceBuilder,
  FeaturePriceVersionBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryDomainEventPublisher } from '../../../../test/infrastructure/in-memory-domain-event-publisher';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { AdjustFeaturePricesUseCase } from '../../application/use-cases/adjust-feature-prices.use-case';
import { CreateFeaturePriceUseCase } from '../../application/use-cases/create-feature-price.use-case';
import { ScheduleFeaturePriceVersionUseCase } from '../../application/use-cases/schedule-feature-price-version.use-case';
import { PriceChangeApplierService } from '../../application/services/price-change-applier.service';
import { InternalBillingPricesAdminController } from './internal-billing-prices-admin.controller';

const NOW = new Date('2026-12-11T15:00:00.000Z');
const CORRELATION_ID = '0197b0a0-0000-7000-8000-0000000000c1';
const OPERATOR = { operator: 'Ana Souza', reason: 'annual adjustment' };

function fakeResponse(): { response: Response; statuses: number[] } {
  const statuses: number[] = [];
  const response = {
    status(code: number) {
      statuses.push(code);
      return this;
    },
  } as unknown as Response;
  return { response, statuses };
}

describe('InternalBillingPricesAdminController', () => {
  let prices: InMemoryFeaturePriceRepository;
  let outbox: InMemoryOutboxPublisher;
  let controller: InternalBillingPricesAdminController;

  beforeEach(async () => {
    const tx = new InMemoryTransactionManager();
    const clock = new AdvanceableClock(NOW);
    outbox = new InMemoryOutboxPublisher(tx);
    prices = new InMemoryFeaturePriceRepository();
    const subscriptions = new InMemorySubscriptionRepository(outbox);
    const applier = new PriceChangeApplierService(
      subscriptions,
      new InMemoryBillingAccountRepository(),
      new InMemoryChargeRepository(),
      new InMemoryDomainEventPublisher(outbox, outbox),
    );
    controller = new InternalBillingPricesAdminController(
      new CreateFeaturePriceUseCase(prices, tx, clock),
      new AdjustFeaturePricesUseCase(prices, subscriptions, tx, clock, applier),
      new ScheduleFeaturePriceVersionUseCase(prices, tx, clock, applier),
    );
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
    await subscriptions.save(
      new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withItems([new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build()])
        .build(),
    );
  });

  it('carries InternalApiGuard and PlatformAdminGuard, so each key alone is refused', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      InternalBillingPricesAdminController,
    ) as unknown[];

    expect(guards).toEqual([InternalApiGuard, PlatformAdminGuard]);
  });

  describe('PUT', () => {
    const key = {
      featureKey: 'CHATBOT',
      countryCode: 'BR',
      tier: 'PLUS',
      cycle: 'MONTHLY',
    } as const;

    it('answers 201 with the new price and version', async () => {
      const { response, statuses } = fakeResponse();

      const body = await controller.put(
        { ...key, amountMinor: 7900, currency: 'BRL', ...OPERATOR },
        CORRELATION_ID,
        response,
      );

      expect(statuses).toEqual([201]);
      expect(body).toEqual({ priceId: expect.any(String), versionId: expect.any(String) });
    });

    it('answers 200 for a hide', async () => {
      const { response, statuses } = fakeResponse();

      const body = await controller.put(
        { ...key, featureKey: 'HOTSITE', tier: 'STANDARD', selectable: false, ...OPERATOR },
        CORRELATION_ID,
        response,
      );

      expect(statuses).toEqual([200]);
      expect(body).toMatchObject({ selectable: false });
    });

    it('maps a duplicate to 409 BILLING_PRICE_ALREADY_EXISTS and sets no success status', async () => {
      const { response, statuses } = fakeResponse();

      await expect(
        controller.put(
          {
            ...key,
            featureKey: 'HOTSITE',
            tier: 'STANDARD',
            amountMinor: 1,
            currency: 'BRL',
            ...OPERATOR,
          },
          CORRELATION_ID,
          response,
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(statuses).toEqual([]);
    });
  });

  describe('POST adjust', () => {
    const body = {
      countryCode: 'BR',
      percent: 10,
      roundToMinor: 1,
      effectiveFrom: '2027-02-01',
      ...OPERATOR,
    };

    it('answers a dry run with 200, the hash and the reach, and sends nothing', async () => {
      const { response, statuses } = fakeResponse();

      const result = await controller.adjust({ dryRun: true }, body, CORRELATION_ID, response);

      expect(statuses).toEqual([200]);
      expect(result).toMatchObject({ affectedTenants: 1, minNoticeDays: 40 });
      expect(outbox.published).toEqual([]);
    });

    it('answers an apply with 201 and the batch', async () => {
      const { response: dry } = fakeResponse();
      const preview = (await controller.adjust({ dryRun: true }, body, CORRELATION_ID, dry)) as {
        previewHash: string;
      };
      const { response, statuses } = fakeResponse();

      const result = await controller.adjust(
        { dryRun: false },
        { ...body, expectedPreviewHash: preview.previewHash },
        CORRELATION_ID,
        response,
      );

      expect(statuses).toEqual([201]);
      expect(result).toMatchObject({ versions: 1, affectedTenants: 1, announced: true });
      expect(outbox.published[0]).toMatchObject({ correlationId: CORRELATION_ID });
    });

    it('refuses an apply without the preview hash with 400 and changes nothing', async () => {
      const { response, statuses } = fakeResponse();

      await expect(
        controller.adjust({ dryRun: false }, body, CORRELATION_ID, response),
      ).rejects.toMatchObject({ status: 400 });

      expect(statuses).toEqual([]);
      expect(prices.saved).toEqual([]);
    });

    it('maps a stale hash to 409 and too little notice to 422', async () => {
      const { response } = fakeResponse();

      await expect(
        controller.adjust(
          { dryRun: false },
          { ...body, expectedPreviewHash: 'f'.repeat(64) },
          CORRELATION_ID,
          response,
        ),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        controller.adjust(
          { dryRun: true },
          { ...body, effectiveFrom: '2027-01-01' },
          CORRELATION_ID,
          response,
        ),
      ).rejects.toMatchObject({ status: 422 });
    });
  });

  describe('POST :featureKey/:countryCode/:tier/versions', () => {
    const path = { featureKey: 'HOTSITE', countryCode: 'BR', tier: 'STANDARD' } as const;
    const body = { amountMinor: 5200, effectiveFrom: '2027-02-01', ...OPERATOR };

    it('answers a dry run with 200 and an apply with 201', async () => {
      const dry = fakeResponse();
      const applied = fakeResponse();

      const preview = await controller.schedule(
        path,
        { dryRun: true },
        body,
        CORRELATION_ID,
        dry.response,
      );
      const result = await controller.schedule(
        path,
        { dryRun: false },
        body,
        CORRELATION_ID,
        applied.response,
      );

      expect(dry.statuses).toEqual([200]);
      expect(preview).toMatchObject({ oldAmountMinor: 4900, newAmountMinor: 5200 });
      expect(applied.statuses).toEqual([201]);
      expect(result).toMatchObject({ versionId: expect.any(String), affectedTenants: 1 });
    });

    it('maps an unchanged amount to 422', async () => {
      const { response } = fakeResponse();

      await expect(
        controller.schedule(
          path,
          { dryRun: false },
          { ...body, amountMinor: 4900 },
          CORRELATION_ID,
          response,
        ),
      ).rejects.toMatchObject({ status: 422 });
    });
  });
});
