import { FeaturePriceBuilder, FeaturePriceVersionBuilder } from '../../../../test/builders/billing';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { ListOperatorPricesUseCase } from './list-operator-prices.use-case';

// 2026-03-15 12:00 UTC is the same calendar day in São Paulo.
const NOON = new Date('2026-03-15T12:00:00Z');

describe('ListOperatorPricesUseCase', () => {
  let repo: InMemoryFeaturePriceRepository;
  let useCase: ListOperatorPricesUseCase;

  beforeEach(() => {
    repo = new InMemoryFeaturePriceRepository();
    useCase = new ListOperatorPricesUseCase(repo, new FixedClock(NOON));
  });

  it('lists an offered price with its amount today and no pending version', async () => {
    repo.seed(
      new FeaturePriceBuilder()
        .withVersions([new FeaturePriceVersionBuilder().withAmountMinor(4900).build()])
        .build(),
    );

    const result = await useCase.execute({ countryCode: 'BR' });

    expect(result).toEqual({
      countryCode: 'BR',
      currency: 'BRL',
      items: [
        {
          featureKey: 'HOTSITE',
          tier: 'STANDARD',
          cycle: 'MONTHLY',
          currency: 'BRL',
          amountMinor: 4900,
          selectable: true,
          upcoming: null,
        },
      ],
    });
  });

  it('keeps a price that is no longer offered, which the selectable read omits', async () => {
    repo.seed(
      new FeaturePriceBuilder()
        .withSelectable(false)
        .withVersions([new FeaturePriceVersionBuilder().withAmountMinor(4900).build()])
        .build(),
    );

    const result = await useCase.execute({ countryCode: 'BR' });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ amountMinor: 4900, selectable: false });
  });

  it('carries the pending version, announced or not', async () => {
    repo.seed(
      new FeaturePriceBuilder()
        .withVersions([
          new FeaturePriceVersionBuilder().withAmountMinor(4900).build(),
          new FeaturePriceVersionBuilder()
            .withEffectiveFrom('2026-07-01')
            .withAmountMinor(5390)
            .withAnnouncedAt(null)
            .build(),
        ])
        .build(),
    );

    const result = await useCase.execute({ countryCode: 'BR' });

    expect(result.items[0]).toMatchObject({
      amountMinor: 4900,
      upcoming: { amountMinor: 5390, effectiveFrom: '2026-07-01', announcedAt: null },
    });
  });

  it('shows the announcement time of an announced pending version', async () => {
    const announcedAt = new Date('2026-05-01T00:00:00Z');
    repo.seed(
      new FeaturePriceBuilder()
        .withVersions([
          new FeaturePriceVersionBuilder().withAmountMinor(4900).build(),
          new FeaturePriceVersionBuilder()
            .withEffectiveFrom('2026-07-01')
            .withAmountMinor(5390)
            .withAnnouncedAt(announcedAt)
            .build(),
        ])
        .build(),
    );

    const result = await useCase.execute({ countryCode: 'BR' });

    expect(result.items[0].upcoming).toEqual({
      amountMinor: 5390,
      effectiveFrom: '2026-07-01',
      announcedAt: announcedAt.toISOString(),
    });
  });

  it('answers a null amount for a price whose first version starts later', async () => {
    repo.seed(
      new FeaturePriceBuilder()
        .withVersions([
          new FeaturePriceVersionBuilder()
            .withEffectiveFrom('2026-09-01')
            .withAmountMinor(4900)
            .build(),
        ])
        .build(),
    );

    const result = await useCase.execute({ countryCode: 'BR' });

    expect(result.items[0]).toMatchObject({
      amountMinor: null,
      upcoming: { amountMinor: 4900, effectiveFrom: '2026-09-01' },
    });
  });

  it('lists only the requested country', async () => {
    repo.seed(
      new FeaturePriceBuilder()
        .withCountryCode('US')
        .withCurrency('USD')
        .withVersions([new FeaturePriceVersionBuilder().withCurrency('USD').build()])
        .build(),
    );

    const result = await useCase.execute({ countryCode: 'BR' });

    expect(result.items).toEqual([]);
  });

  it('rejects a malformed country code', async () => {
    await expect(useCase.execute({ countryCode: '' })).rejects.toThrow();
  });
});
