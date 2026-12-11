import { CHATBOT_TIERS, type ChatbotTier, type FeatureKey } from '@ikaro/validation';
import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../shared/value-objects/country-code.vo';
import { FeaturePriceInvariantError } from './errors/billing-domain.error';
import { MinorAmount } from './value-objects/minor-amount.vo';

/** `CHATBOT` is sold as `BASIC` or `PLUS`; every other feature has the single tier `STANDARD`. */
export type FeatureTier = ChatbotTier | 'STANDARD';

/** v1 sells monthly only; annual billing (slice H) relaxes this by an expand migration. */
export type FeaturePriceCycle = 'MONTHLY';

export interface FeaturePriceVersion {
  readonly id: string;
  readonly amount: MinorAmount;
  // A service-period start date: an invoice snapshots this amount only when its period starts on
  // or after this date (docs/DOMAIN_MODEL.md § Aggregate: FeaturePrice).
  readonly effectiveFrom: CalendarDate;
  readonly announcedAt: Date | null;
  readonly createdBy: string;
  readonly reason: string;
  // Set when a newer pending version replaces this not-yet-effective one; the row is kept as history.
  readonly supersededAt: Date | null;
  readonly batchId: string | null;
}

export interface FeaturePriceProps {
  id: string;
  featureKey: FeatureKey;
  countryCode: CountryCode;
  tier: FeatureTier;
  cycle: FeaturePriceCycle;
  currency: string;
  // false hides the price from NEW selection; an existing subscriber keeps renewing it.
  selectable: boolean;
  versions: FeaturePriceVersion[];
}

export type NewFeaturePriceVersion = Omit<FeaturePriceVersion, 'supersededAt'>;

/** What a save() must write, and nothing else (the price row, its visibility, new and replaced versions). */
export interface FeaturePriceChanges {
  readonly isNew: boolean;
  readonly selectableChanged: boolean;
  readonly addedVersions: readonly FeaturePriceVersion[];
  readonly supersededVersions: readonly FeaturePriceVersion[];
}

/**
 * Platform-wide price list entry (no `tenant_id` — the documented exemption, see
 * docs/TENANT_ISOLATION_STRATEGY.md): one row per feature × country × tier × cycle, with its
 * dated amounts as immutable versions. The operator write path (UC-112, M26-S38) schedules a
 * version, supersedes the pending ones it replaces and hides a price; the aggregate remembers what
 * changed so its repository writes only that.
 */
export class FeaturePrice extends AggregateRoot {
  readonly id: string;
  readonly featureKey: FeatureKey;
  readonly countryCode: CountryCode;
  readonly tier: FeatureTier;
  readonly cycle: FeaturePriceCycle;
  readonly currency: string;
  private _selectable: boolean;
  private readonly _versions: FeaturePriceVersion[];
  private _isNew = false;
  private _selectableChanged = false;
  private readonly _addedVersionIds = new Set<string>();
  private readonly _supersededVersionIds = new Set<string>();

  private constructor(props: FeaturePriceProps) {
    super();
    this.id = props.id;
    this.featureKey = props.featureKey;
    this.countryCode = props.countryCode;
    this.tier = props.tier;
    this.cycle = props.cycle;
    this.currency = props.currency;
    this._selectable = props.selectable;
    this._versions = [...props.versions];
  }

  static create(props: Omit<FeaturePriceProps, 'versions'>): FeaturePrice {
    FeaturePrice.assertShape(props);
    const price = new FeaturePrice({ ...props, versions: [] });
    price._isNew = true;
    return price;
  }

  static reconstitute(props: FeaturePriceProps): FeaturePrice {
    return new FeaturePrice(props);
  }

  get versions(): readonly FeaturePriceVersion[] {
    return [...this._versions];
  }

  get selectable(): boolean {
    return this._selectable;
  }

  /**
   * Hides the price from NEW selection (`false`); a subscriber who already has it keeps renewing it
   * (`versionInForceAt` ignores visibility). Re-offering a hidden price is not an operator action yet.
   */
  setSelectable(selectable: boolean): void {
    if (this._selectable === selectable) return;
    this._selectable = selectable;
    this._selectableChanged = true;
  }

  /**
   * Appends a dated version. It must start strictly after the latest version that is still live:
   * a version in effect is immutable history, and `(price, effective_from)` is unique among the
   * non-superseded ones. Superseding a pending version is M26's write path, not this method.
   */
  addVersion(version: NewFeaturePriceVersion): void {
    if (version.amount.currency !== this.currency) {
      throw new FeaturePriceInvariantError(
        `version currency ${version.amount.currency} does not match the price currency ${this.currency}`,
      );
    }
    const latest = this.latestLiveVersion();
    if (latest && !latest.effectiveFrom.isBefore(version.effectiveFrom)) {
      throw new FeaturePriceInvariantError(
        `version effectiveFrom ${version.effectiveFrom.value} must be later than the latest version's ${latest.effectiveFrom.value}`,
      );
    }
    const added: FeaturePriceVersion = { ...version, supersededAt: null };
    this._versions.push(added);
    this._addedVersionIds.add(added.id);
  }

  /**
   * The operator's schedule of one dated amount: every pending version (live and not in force yet,
   * whatever its date) is replaced, then the new one is appended. Superseding first is what lets the
   * new version sit strictly after the version in force; the replaced rows are kept as history.
   */
  scheduleVersion(version: NewFeaturePriceVersion, today: CalendarDate, at: Date): void {
    this.supersedePending(today, at);
    this.addVersion(version);
  }

  /** Marks every live version that has not started by `today` as superseded; returns their ids. */
  supersedePending(today: CalendarDate, at: Date): string[] {
    const superseded: string[] = [];
    this._versions.forEach((version, index) => {
      if (version.supersededAt !== null || !today.isBefore(version.effectiveFrom)) return;
      this._versions[index] = { ...version, supersededAt: at };
      this._supersededVersionIds.add(version.id);
      superseded.push(version.id);
    });
    return superseded;
  }

  /** The live versions that have not started by `date`, earliest first (what a schedule would replace). */
  pendingVersionsAfter(date: CalendarDate): FeaturePriceVersion[] {
    return this._versions
      .filter((version) => version.supersededAt === null && date.isBefore(version.effectiveFrom))
      .sort((a, b) => a.effectiveFrom.value.localeCompare(b.effectiveFrom.value));
  }

  /** Reads and clears what changed since the aggregate was built, for the repository's `save()`. */
  takeChanges(): FeaturePriceChanges {
    const changes: FeaturePriceChanges = {
      isNew: this._isNew,
      selectableChanged: this._selectableChanged,
      addedVersions: this._versions.filter((version) => this._addedVersionIds.has(version.id)),
      supersededVersions: this._versions.filter((version) =>
        this._supersededVersionIds.has(version.id),
      ),
    };
    this._isNew = false;
    this._selectableChanged = false;
    this._addedVersionIds.clear();
    this._supersededVersionIds.clear();
    return changes;
  }

  /**
   * The version whose `effectiveFrom` is the latest one not after `date`, ignoring superseded
   * versions; null when none has started yet. Deliberately ignores `selectable`: a hidden price
   * still renews for the subscribers who already have it.
   */
  versionInForceAt(date: CalendarDate): FeaturePriceVersion | null {
    let inForce: FeaturePriceVersion | null = null;
    for (const version of this._versions) {
      if (version.supersededAt !== null) continue;
      if (date.isBefore(version.effectiveFrom)) continue;
      if (inForce === null || inForce.effectiveFrom.isBefore(version.effectiveFrom)) {
        inForce = version;
      }
    }
    return inForce;
  }

  /**
   * The versions a manager may be told about: announced (the fan-out has run), not superseded and
   * starting after `date`, earliest first. A version the operator only created is never shown.
   */
  announcedVersionsAfter(date: CalendarDate): FeaturePriceVersion[] {
    return this._versions
      .filter(
        (version) =>
          version.supersededAt === null &&
          version.announcedAt !== null &&
          date.isBefore(version.effectiveFrom),
      )
      .sort((a, b) => a.effectiveFrom.value.localeCompare(b.effectiveFrom.value));
  }

  private latestLiveVersion(): FeaturePriceVersion | null {
    let latest: FeaturePriceVersion | null = null;
    for (const version of this._versions) {
      if (version.supersededAt !== null) continue;
      if (latest === null || latest.effectiveFrom.isBefore(version.effectiveFrom)) {
        latest = version;
      }
    }
    return latest;
  }

  private static assertShape(props: Omit<FeaturePriceProps, 'versions'>): void {
    const validTiers: readonly FeatureTier[] =
      props.featureKey === 'CHATBOT' ? CHATBOT_TIERS : ['STANDARD'];
    if (!validTiers.includes(props.tier)) {
      throw new FeaturePriceInvariantError(
        `tier ${props.tier} is not offered for ${props.featureKey} (expected ${validTiers.join(' | ')})`,
      );
    }
    if (props.cycle !== 'MONTHLY') {
      throw new FeaturePriceInvariantError(
        `cycle ${props.cycle} is not offered yet (MONTHLY only)`,
      );
    }
    const countryCurrency = props.countryCode.spec.currency;
    if (props.currency !== countryCurrency) {
      throw new FeaturePriceInvariantError(
        `currency ${props.currency} does not match ${props.countryCode.value} (${countryCurrency})`,
      );
    }
  }
}
