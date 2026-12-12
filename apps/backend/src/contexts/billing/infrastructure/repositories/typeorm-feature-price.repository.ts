import { Injectable } from '@nestjs/common';
import { mapSequentially } from '../../../../shared/utils/sequential';
import { InjectRepository } from '@nestjs/typeorm';
import type { FeatureKey } from '@ikaro/validation';
import { EntityManager, In, QueryFailedError, Repository } from 'typeorm';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { runInNewTransaction } from '../../../../shared/infrastructure/run-in-new-transaction';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { IFeaturePriceRepository } from '../../application/ports/feature-price-repository.port';
import {
  FeaturePrice,
  FeaturePriceCycle,
  FeaturePriceVersion,
  FeatureTier,
} from '../../domain/feature-price.aggregate';
import { PriceAlreadyExistsError } from '../../domain/errors/feature-price-change.errors';
import { MinorAmount } from '../../domain/value-objects/minor-amount.vo';
import { FeaturePriceVersionEntity } from '../entities/feature-price-version.entity';
import { FeaturePriceEntity } from '../entities/feature-price.entity';

const FEATURE_PRICE_KEY_UNIQUE = 'UQ_billing_feature_prices_key';

/**
 * Adapter for the platform-wide price list: no method takes a tenant id, because the list has none
 * (documented exemption). The operator's write path (UC-112) reads and writes through the ambient
 * transaction, so the lock it takes lives as long as the use case's `txManager.run()`.
 */
@Injectable()
export class TypeOrmFeaturePriceRepository implements IFeaturePriceRepository {
  constructor(
    @InjectRepository(FeaturePriceEntity)
    private readonly priceRepo: Repository<FeaturePriceEntity>,
    @InjectRepository(FeaturePriceVersionEntity)
    private readonly versionRepo: Repository<FeaturePriceVersionEntity>,
  ) {}

  async findByNaturalKey(
    featureKey: FeatureKey,
    countryCode: CountryCode,
    tier: FeatureTier,
    cycle: FeaturePriceCycle,
  ): Promise<FeaturePrice | null> {
    // The ambient transaction's connection when there is one (the operator's create and hide read
    // the key inside theirs), the pool otherwise.
    const manager = getActiveEntityManager() ?? this.priceRepo.manager;
    const entity = await manager.findOne(FeaturePriceEntity, {
      where: { featureKey, countryCode: countryCode.value, tier, cycle },
    });
    if (!entity) return null;
    const versions = await manager.find(FeaturePriceVersionEntity, {
      where: { featurePriceId: entity.id },
    });
    return this.toDomain(entity, versions);
  }

  async listSelectableByCountry(countryCode: CountryCode): Promise<FeaturePrice[]> {
    const entities = await this.priceRepo.find({
      where: { countryCode: countryCode.value, selectable: true },
      order: { featureKey: 'ASC', tier: 'ASC' },
    });
    if (entities.length === 0) return [];
    const versions = await this.versionRepo.find({
      where: { featurePriceId: In(entities.map((entity) => entity.id)) },
    });
    return entities.map((entity) =>
      this.toDomain(
        entity,
        versions.filter((version) => version.featurePriceId === entity.id),
      ),
    );
  }

  async findAllByCountry(countryCode: CountryCode): Promise<FeaturePrice[]> {
    const manager = getActiveEntityManager() ?? this.priceRepo.manager;
    const entities = await manager.find(FeaturePriceEntity, {
      where: { countryCode: countryCode.value },
      order: { id: 'ASC' },
    });
    return this.withVersions(manager, entities);
  }

  async findByCountryForUpdate(
    countryCode: CountryCode,
    ids?: readonly string[],
  ): Promise<FeaturePrice[]> {
    const manager = getActiveEntityManager();
    if (!manager) {
      throw new Error('findByCountryForUpdate must be called inside an active transaction');
    }
    if (ids?.length === 0) return [];
    const builder = manager
      .getRepository(FeaturePriceEntity)
      .createQueryBuilder('p')
      .where('p.country_code = :country', { country: countryCode.value })
      .orderBy('p.id', 'ASC')
      .setLock('pessimistic_write');
    if (ids) builder.andWhere('p.id IN (:...ids)', { ids });
    return this.withVersions(manager, await builder.getMany());
  }

  async save(price: FeaturePrice): Promise<void> {
    const manager = getActiveEntityManager();
    if (manager) {
      await this.persist(manager, price);
    } else {
      await runInNewTransaction(this.priceRepo.manager, (tx) => this.persist(tx, price));
    }
  }

  private async persist(manager: EntityManager, price: FeaturePrice): Promise<void> {
    const changes = price.takeChanges();
    if (changes.isNew) {
      await this.insertPrice(manager, price);
    } else if (changes.selectableChanged) {
      // A plain statement: `updated_at` is mapped insert/update-false (the column has no trigger),
      // so the entity update would skip it.
      await manager.query(
        `UPDATE "billing"."feature_prices" SET "selectable" = $2, "updated_at" = now() WHERE "id" = $1`,
        [price.id, price.selectable],
      );
    }
    await mapSequentially(changes.supersededVersions, (version) =>
      manager.update(
        FeaturePriceVersionEntity,
        { id: version.id },
        { supersededAt: version.supersededAt },
      ),
    );
    if (changes.addedVersions.length > 0) {
      await manager.insert(
        FeaturePriceVersionEntity,
        changes.addedVersions.map((version) => ({
          id: version.id,
          featurePriceId: price.id,
          amountMinor: version.amount.amountMinor,
          effectiveFrom: version.effectiveFrom.value,
          announcedAt: version.announcedAt,
          createdBy: version.createdBy,
          reason: version.reason,
          supersededAt: version.supersededAt,
          batchId: version.batchId,
        })),
      );
    }
  }

  private async insertPrice(manager: EntityManager, price: FeaturePrice): Promise<void> {
    try {
      await manager.insert(FeaturePriceEntity, {
        id: price.id,
        featureKey: price.featureKey,
        countryCode: price.countryCode.value,
        tier: price.tier,
        cycle: price.cycle,
        currency: price.currency,
        selectable: price.selectable,
      });
    } catch (err) {
      const driverError = err instanceof QueryFailedError ? err.driverError : undefined;
      if (driverError?.code === '23505' && driverError.constraint === FEATURE_PRICE_KEY_UNIQUE) {
        throw new PriceAlreadyExistsError();
      }
      throw err;
    }
  }

  private async withVersions(
    manager: EntityManager,
    entities: FeaturePriceEntity[],
  ): Promise<FeaturePrice[]> {
    if (entities.length === 0) return [];
    const versions = await manager.find(FeaturePriceVersionEntity, {
      where: { featurePriceId: In(entities.map((entity) => entity.id)) },
    });
    return entities.map((entity) =>
      this.toDomain(
        entity,
        versions.filter((version) => version.featurePriceId === entity.id),
      ),
    );
  }

  private toDomain(
    entity: FeaturePriceEntity,
    versions: FeaturePriceVersionEntity[],
  ): FeaturePrice {
    // CHAR(n) columns come back space-padded when shorter; these are exactly 2 and 3 wide.
    const currency = entity.currency.trim();
    return FeaturePrice.reconstitute({
      id: entity.id,
      featureKey: entity.featureKey as FeatureKey,
      countryCode: CountryCode.reconstitute(entity.countryCode.trim()),
      tier: entity.tier as FeatureTier,
      cycle: entity.cycle as FeaturePriceCycle,
      currency,
      selectable: entity.selectable,
      versions: versions.map((version) => this.versionToDomain(version, currency)),
    });
  }

  private versionToDomain(
    version: FeaturePriceVersionEntity,
    currency: string,
  ): FeaturePriceVersion {
    return {
      id: version.id,
      amount: MinorAmount.reconstitute(version.amountMinor, currency),
      effectiveFrom: CalendarDate.reconstitute(version.effectiveFrom),
      announcedAt: version.announcedAt,
      createdBy: version.createdBy,
      reason: version.reason,
      supersededAt: version.supersededAt,
      batchId: version.batchId,
    };
  }
}
