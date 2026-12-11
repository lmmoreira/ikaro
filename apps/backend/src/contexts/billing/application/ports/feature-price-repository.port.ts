import type { FeatureKey } from '@ikaro/validation';
import type {
  FeaturePrice,
  FeaturePriceCycle,
  FeatureTier,
} from '../../domain/feature-price.aggregate';
import type { CountryCode } from '../../../../shared/value-objects/country-code.vo';

export const FEATURE_PRICE_REPOSITORY = Symbol('IFeaturePriceRepository');

/**
 * The platform-wide price list (no tenant id anywhere): the reads every flow uses, and the
 * operator's write path (UC-112): a locked read of a country's prices and a `save()` that writes
 * what the aggregate changed.
 */
export interface IFeaturePriceRepository {
  findByNaturalKey(
    featureKey: FeatureKey,
    countryCode: CountryCode,
    tier: FeatureTier,
    cycle: FeaturePriceCycle,
  ): Promise<FeaturePrice | null>;

  /** Every price a manager may pick for a NEW selection in this country (`selectable = true`). */
  listSelectableByCountry(countryCode: CountryCode): Promise<FeaturePrice[]>;

  /** Every price of the country, hidden ones included, ordered by id (the operator's dry run). */
  findAllByCountry(countryCode: CountryCode): Promise<FeaturePrice[]>;

  /**
   * The country's price rows (all of them, or only `ids`) locked `FOR UPDATE` in ONE batched query
   * ordered by id (lock B-P1, docs/LOCK_CATALOG.md), each with its versions. Must run inside
   * `ITransactionManager.run()`: a lock outside a transaction would be released at once.
   */
  findByCountryForUpdate(
    countryCode: CountryCode,
    ids?: readonly string[],
  ): Promise<FeaturePrice[]>;

  /**
   * Writes what the aggregate changed: a new price row, its visibility, new versions and the ones
   * superseded. A create for a natural key that already exists throws `PriceAlreadyExistsError`
   * (the unique key is the backstop of two concurrent creates).
   */
  save(price: FeaturePrice): Promise<void>;
}
