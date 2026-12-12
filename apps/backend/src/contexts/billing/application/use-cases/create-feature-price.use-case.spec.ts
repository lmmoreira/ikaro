import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { FeaturePriceBuilder, FeaturePriceVersionBuilder } from '../../../../test/builders/billing';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import {
  MinorAmountValidationError,
  NoPriceForCountryError,
} from '../../domain/errors/billing-domain.error';
import {
  PriceAlreadyExistsError,
  PriceCurrencyMismatchError,
  PriceCycleNotAvailableError,
} from '../../domain/errors/feature-price-change.errors';
import {
  CreateFeaturePriceUseCase,
  type CreateFeaturePriceUseCaseInput,
} from './create-feature-price.use-case';

const NOW = new Date('2026-12-11T15:00:00.000Z');

const base = {
  featureKey: 'CHATBOT',
  countryCode: 'BR',
  tier: 'PLUS',
  cycle: 'MONTHLY',
  operator: 'Ana Souza',
  reason: 'new offer',
  correlationId: 'corr-1',
} as const;

const create = (
  overrides: Partial<CreateFeaturePriceUseCaseInput & { kind: 'CREATE' }> = {},
): CreateFeaturePriceUseCaseInput => ({
  ...base,
  kind: 'CREATE',
  amountMinor: 7900,
  currency: 'BRL',
  ...overrides,
});

describe('CreateFeaturePriceUseCase', () => {
  let prices: InMemoryFeaturePriceRepository;
  let useCase: CreateFeaturePriceUseCase;

  beforeEach(() => {
    prices = new InMemoryFeaturePriceRepository();
    useCase = new CreateFeaturePriceUseCase(
      prices,
      new InMemoryTransactionManager(),
      new AdvanceableClock(NOW),
    );
  });

  describe('create', () => {
    it('creates a selectable price effective today in the country, unannounced and with no lock', async () => {
      const result = await useCase.execute(create());

      expect(result).toMatchObject({ kind: 'CREATED' });
      const [saved] = prices.saved;
      expect(saved).toMatchObject({ featureKey: 'CHATBOT', tier: 'PLUS', selectable: true });
      expect(saved!.versions).toHaveLength(1);
      expect(saved!.versions[0]).toMatchObject({
        announcedAt: null,
        batchId: null,
        createdBy: 'Ana Souza',
        reason: 'new offer',
      });
      expect(saved!.versions[0]!.effectiveFrom.value).toBe('2026-12-11');
      expect(saved!.versions[0]!.amount.amountMinor).toBe(7900);
      expect(prices.lockedReads).toEqual([]);
    });

    it('uses the country’s calendar day, not the server’s, near midnight UTC', async () => {
      // 02:00 UTC on the 12th is still the 11th in São Paulo.
      useCase = new CreateFeaturePriceUseCase(
        prices,
        new InMemoryTransactionManager(),
        new AdvanceableClock(new Date('2026-12-12T02:00:00.000Z')),
      );

      await useCase.execute(create());

      expect(prices.saved[0]!.versions[0]!.effectiveFrom.value).toBe('2026-12-11');
    });

    it('refuses a price that already exists, hidden or not', async () => {
      prices.seed(
        new FeaturePriceBuilder()
          .withFeatureKey('CHATBOT')
          .withTier('PLUS')
          .withSelectable(false)
          .build(),
      );

      await expect(useCase.execute(create())).rejects.toBeInstanceOf(PriceAlreadyExistsError);
      expect(prices.saved).toEqual([]);
    });

    it('refuses a currency that is not the country’s', async () => {
      await expect(useCase.execute(create({ currency: 'USD' }))).rejects.toBeInstanceOf(
        PriceCurrencyMismatchError,
      );
    });

    it('refuses a cycle that is not sold yet', async () => {
      await expect(useCase.execute(create({ cycle: 'ANNUAL' }))).rejects.toBeInstanceOf(
        PriceCycleNotAvailableError,
      );
    });

    it('refuses a negative amount', async () => {
      await expect(useCase.execute(create({ amountMinor: -1 }))).rejects.toBeInstanceOf(
        MinorAmountValidationError,
      );
    });
  });

  describe('hide', () => {
    const hide = (overrides: Partial<CreateFeaturePriceUseCaseInput> = {}) =>
      ({
        ...base,
        featureKey: 'HOTSITE',
        tier: 'STANDARD',
        kind: 'HIDE',
        ...overrides,
      }) as CreateFeaturePriceUseCaseInput;

    const seedHotsite = () => {
      const price = new FeaturePriceBuilder()
        .withFeatureKey('HOTSITE')
        .withVersions([new FeaturePriceVersionBuilder().withEffectiveFrom('2026-01-01').build()])
        .build();
      prices.seed(price);
      return price;
    };

    it('hides the price under the B-P1 row lock on that one row, keeping its versions', async () => {
      const price = seedHotsite();

      const result = await useCase.execute(hide());

      expect(result).toEqual({ kind: 'HIDDEN', priceId: price.id, selectable: false });
      expect(price.selectable).toBe(false);
      expect(prices.lockedReads).toEqual([{ countryCode: 'BR', ids: [price.id] }]);
      expect(price.versions).toHaveLength(1);
    });

    it('is idempotent: hiding a hidden price saves nothing', async () => {
      const price = seedHotsite();
      price.setSelectable(false);
      price.takeChanges();

      const result = await useCase.execute(hide());

      expect(result).toMatchObject({ kind: 'HIDDEN' });
      expect(prices.saved).toEqual([]);
    });

    it('refuses an unknown price', async () => {
      await expect(useCase.execute(hide())).rejects.toBeInstanceOf(NoPriceForCountryError);
    });
  });
});
