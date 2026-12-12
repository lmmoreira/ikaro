import type { FeatureKey } from '@ikaro/validation';
import { IFeaturePriceRepository } from '../../../contexts/billing/application/ports/feature-price-repository.port';
import {
  FeaturePrice,
  FeaturePriceCycle,
  FeatureTier,
} from '../../../contexts/billing/domain/feature-price.aggregate';
import { CountryCode } from '../../../shared/value-objects/country-code.vo';
import { PriceAlreadyExistsError } from '../../../contexts/billing/domain/errors/feature-price-change.errors';

export class InMemoryFeaturePriceRepository implements IFeaturePriceRepository {
  private readonly store: FeaturePrice[] = [];
  /** Every `findByCountryForUpdate` call, so a spec can tell the locked read from a plain one. */
  readonly lockedReads: { countryCode: string; ids: readonly string[] | undefined }[] = [];
  /** Every price handed to `save()`, in order. */
  readonly saved: FeaturePrice[] = [];
  /** Test seam: the next `save()` throws this once (a forced failure to prove a rollback). */
  private nextSaveError: unknown;

  /** Test seam: the real adapter is read-only until M26, so tests seed prices directly. */
  seed(...prices: FeaturePrice[]): void {
    this.store.push(...prices);
  }

  /** Test seam: forgets every seeded price (a spec for a missing renewable price). */
  clear(): void {
    this.store.length = 0;
  }

  async findByNaturalKey(
    featureKey: FeatureKey,
    countryCode: CountryCode,
    tier: FeatureTier,
    cycle: FeaturePriceCycle,
  ): Promise<FeaturePrice | null> {
    return (
      this.store.find(
        (price) =>
          price.featureKey === featureKey &&
          price.countryCode.value === countryCode.value &&
          price.tier === tier &&
          price.cycle === cycle,
      ) ?? null
    );
  }

  async listSelectableByCountry(countryCode: CountryCode): Promise<FeaturePrice[]> {
    return this.store.filter(
      (price) => price.countryCode.value === countryCode.value && price.selectable,
    );
  }

  async findAllByCountry(countryCode: CountryCode): Promise<FeaturePrice[]> {
    return this.byCountry(countryCode);
  }

  async findByCountryForUpdate(
    countryCode: CountryCode,
    ids?: readonly string[],
  ): Promise<FeaturePrice[]> {
    this.lockedReads.push({ countryCode: countryCode.value, ids });
    return this.byCountry(countryCode).filter((price) => !ids || ids.includes(price.id));
  }

  failNextSave(error: unknown): void {
    this.nextSaveError = error;
  }

  async save(price: FeaturePrice): Promise<void> {
    if (this.nextSaveError !== undefined) {
      const error = this.nextSaveError;
      this.nextSaveError = undefined;
      throw error;
    }
    const changes = price.takeChanges();
    if (changes.isNew) {
      const duplicate = this.store.some(
        (stored) =>
          stored.featureKey === price.featureKey &&
          stored.countryCode.value === price.countryCode.value &&
          stored.tier === price.tier &&
          stored.cycle === price.cycle,
      );
      if (duplicate) throw new PriceAlreadyExistsError();
      this.store.push(price);
    }
    this.saved.push(price);
  }

  private byCountry(countryCode: CountryCode): FeaturePrice[] {
    return this.store
      .filter((price) => price.countryCode.value === countryCode.value)
      .sort((a, b) => a.id.localeCompare(b.id));
  }
}
