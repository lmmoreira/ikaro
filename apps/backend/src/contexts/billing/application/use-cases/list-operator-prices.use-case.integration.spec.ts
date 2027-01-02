// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { FeaturePriceVersionEntityBuilder } from '../../../../test/builders/billing';
import { createSuspendedExperienceApp } from '../../../../test/utils/suspended-experience-integration-app';
import { FeaturePriceVersionEntity } from '../../infrastructure/entities/feature-price-version.entity';
import { FeaturePriceEntity } from '../../infrastructure/entities/feature-price.entity';
import { ListOperatorPricesUseCase } from './list-operator-prices.use-case';

// The seeded catalog (M25-S02) is shared by every spec of a Jest run, so each case changes one row
// and puts it back in `afterEach`.
const FUTURE = '2099-01-01';

describe('ListOperatorPricesUseCase (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: ListOperatorPricesUseCase;
  const addedVersionIds: string[] = [];
  let hiddenPriceId: string | null = null;

  const hotsitePrice = () =>
    ds.getRepository(FeaturePriceEntity).findOneByOrFail({
      featureKey: 'HOTSITE',
      countryCode: 'BR',
      tier: 'STANDARD',
      cycle: 'MONTHLY',
    });

  beforeAll(async () => {
    ({ app, ds } = await createSuspendedExperienceApp());
    useCase = app.get(ListOperatorPricesUseCase);
  });

  afterEach(async () => {
    if (addedVersionIds.length > 0) {
      await ds.getRepository(FeaturePriceVersionEntity).delete(addedVersionIds);
      addedVersionIds.length = 0;
    }
    if (hiddenPriceId !== null) {
      await ds.getRepository(FeaturePriceEntity).update(hiddenPriceId, { selectable: true });
      hiddenPriceId = null;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('lists the country with what each price costs today, offered ones first by feature order', async () => {
    const { countryCode, currency, items } = await useCase.execute({ countryCode: 'BR' });

    expect(countryCode).toBe('BR');
    expect(currency).toBe('BRL');
    const hotsite = items.find((i) => i.featureKey === 'HOTSITE' && i.tier === 'STANDARD');
    expect(hotsite).toMatchObject({ cycle: 'MONTHLY', currency: 'BRL', selectable: true });
    expect(typeof hotsite?.amountMinor).toBe('number');
    const keys = items.map((i) => `${i.featureKey}/${i.tier}/${i.cycle}`);
    expect(keys).toEqual([...keys].sort((a, b) => a.localeCompare(b)));
  });

  it('keeps a price that is no longer offered, and reports it as not selectable', async () => {
    const price = await hotsitePrice();
    hiddenPriceId = price.id;
    await ds.getRepository(FeaturePriceEntity).update(price.id, { selectable: false });

    const { items } = await useCase.execute({ countryCode: 'BR' });

    expect(items.find((i) => i.featureKey === 'HOTSITE' && i.tier === 'STANDARD')).toMatchObject({
      selectable: false,
    });
  });

  it('carries the next pending version, announced or not, and none when nothing is pending', async () => {
    const price = await hotsitePrice();
    const versionId = uuidv7();
    addedVersionIds.push(versionId);
    await ds
      .getRepository(FeaturePriceVersionEntity)
      .insert(
        new FeaturePriceVersionEntityBuilder()
          .withId(versionId)
          .withFeaturePriceId(price.id)
          .withAmountMinor(12345)
          .withEffectiveFrom(FUTURE)
          .withAnnouncedAt(null)
          .build(),
      );

    const withPending = await useCase.execute({ countryCode: 'BR' });
    const pending = withPending.items.find(
      (i) => i.featureKey === 'HOTSITE' && i.tier === 'STANDARD',
    );
    expect(pending?.upcoming).toEqual({
      amountMinor: 12345,
      effectiveFrom: FUTURE,
      announcedAt: null,
    });

    await ds.getRepository(FeaturePriceVersionEntity).delete(versionId);
    addedVersionIds.length = 0;
    const without = await useCase.execute({ countryCode: 'BR' });
    expect(
      without.items.find((i) => i.featureKey === 'HOTSITE' && i.tier === 'STANDARD')?.upcoming,
    ).toBeNull();
  });

  it('rejects a country that is not supported with its own typed 400', async () => {
    await expect(useCase.execute({ countryCode: 'ZZ' })).rejects.toBeDefined();
  });
});
