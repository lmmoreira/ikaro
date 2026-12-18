import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { Money } from '../../../shared/value-objects/money';
import { normalizeOptionalText, normalizeText } from '../../../shared/utils/text-normalization';
import { ClassResourceSlot } from './class-resource-slot';
import {
  BookingServiceBookingConfigModelMismatchError,
  BookingServiceBookingModelImmutableError,
  BookingServiceBookingModelMismatchError,
  BookingServiceHasLegsError,
  BookingServiceLegsCustomDurationConflictError,
  BookingServiceLegsTooFewError,
  ServiceBookingPolicyInvalidError,
  ServiceBufferAfterMinutesInvalidError,
  ServiceDeactivatedError,
  ServiceDurationInvalidError,
  ServiceDurationPolicyRequiresPricingError,
  ServiceLegInvalidError,
  ServiceLoyaltyPointsInvalidError,
  ServiceNameRequiredError,
  ServicePriceInvalidError,
  TenantIdRequiredError,
} from './errors/booking-domain.error';
import {
  ActiveResourceIdsByType,
  assertClassResourceSlotsAvailable,
  assertClassResourceSlotsMatchBookingModel,
  assertResourceRequirementsAvailable,
} from './resource-requirement-availability';
import { CreateResourceRequirementProps, ResourceRequirement } from './resource-requirement';
import {
  reconcileLegs,
  reconcileRequirements,
  ServiceLegInput,
} from './service-requirement-identity';
import { ServiceLeg } from './service-leg';
import { computeLegsTotalSpanMinutes } from './service-leg-span';
import { ServicePublicProfile } from './service-public-profile.vo';
import { ServicePublicSlug } from './service-public-slug.vo';
import {
  CreateServiceProps,
  defaultServiceBookingPolicyProps,
  defaultServicePublicPageProps,
  ServiceBookingModel,
  ServiceBookingPolicyProps,
  ServiceProps,
} from './service.types';

// Re-exported for the many existing external call sites that import these from this file.
export type { CreateServiceProps, ServiceBookingModel, ServiceBookingPolicyProps, ServiceProps };
// Pure re-exports (never used as a type annotation within this file itself) — export...from
// directly instead of importing-then-re-exporting.
export type {
  ServiceApprovalMode,
  ServiceDurationPolicy,
  ServicePricingPolicy,
} from './service.types';

export class Service extends AggregateRoot {
  private readonly props: ServiceProps;
  // Tracks whether resourceRequirements/legs/classResourceSlots changed since this instance was
  // constructed — the repository uses this to skip the child-table sync
  // (up to 20 legs x 20 requirements x 50 pool IDs = ~20,000 rows to compare and save) on a save that only touched a
  // scalar field (name/price/isActive/etc). true on create() (initial children, if any, must be
  // persisted); false on reconstitute() until a setter below flips it.
  private childrenDirty: boolean;

  private constructor(props: ServiceProps, childrenDirty: boolean) {
    super();
    this.props = props;
    this.childrenDirty = childrenDirty;
  }

  get hasChildrenChanges(): boolean {
    return this.childrenDirty;
  }

  get id(): string {
    return this.props.id;
  }
  get tenantId(): string {
    return this.props.tenantId;
  }
  get name(): string {
    return this.props.name;
  }
  get description(): string | null {
    return this.props.description;
  }
  get price(): Money {
    return this.props.price;
  }
  get durationMinutes(): number {
    return this.props.durationMinutes;
  }
  get loyaltyPointsValue(): number {
    return this.props.loyaltyPointsValue;
  }
  get requiresPickupAddress(): boolean {
    return this.props.requiresPickupAddress;
  }
  get isActive(): boolean {
    return this.props.isActive;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }
  get bookingModel(): ServiceBookingModel {
    return this.props.bookingModel;
  }
  get resourceRequirements(): ResourceRequirement[] {
    return [...this.props.resourceRequirements];
  }
  get bufferAfterMinutes(): number | null {
    return this.props.bufferAfterMinutes;
  }
  // The only place a null buffer resolves: null = inherit the tenant's current default, a number
  // (including 0) is the service's own explicit override. Every availability read and occupancy
  // write path goes through this so the gap offered always equals the gap persisted (TD51-S00).
  effectiveBufferAfterMinutes(tenantDefaultMinutes: number): number {
    return this.props.bufferAfterMinutes ?? tenantDefaultMinutes;
  }
  get legs(): ServiceLeg[] | null {
    return this.props.legs ? [...this.props.legs] : null;
  }
  get classResourceSlots(): ClassResourceSlot[] | null {
    return this.props.classResourceSlots ? [...this.props.classResourceSlots] : null;
  }
  get bookingPolicy(): ServiceBookingPolicyProps {
    return { ...this.props.bookingPolicy };
  }
  get publicPagePublished(): boolean {
    return this.props.publicPagePublished;
  }
  get publicSlug(): ServicePublicSlug | null {
    return this.props.publicSlug;
  }
  get publicProfile(): ServicePublicProfile | null {
    return this.props.publicProfile;
  }

  private static validateFields(
    name: string,
    price: Money,
    durationMinutes: number,
    loyaltyPointsValue: number,
  ): string {
    const normalizedName = normalizeText(name);
    if (!normalizedName) throw new ServiceNameRequiredError();
    if (price.amount.isNegative() || price.amount.isZero()) throw new ServicePriceInvalidError();
    if (durationMinutes <= 0) throw new ServiceDurationInvalidError();
    if (loyaltyPointsValue < 0) throw new ServiceLoyaltyPointsInvalidError();
    return normalizedName;
  }

  // Split out of create() to stay under docs/CODE_STANDARDS.md's function-length limit.
  private static buildCreateProps(
    input: CreateServiceProps,
    normalizedName: string,
    classResourceSlots: ClassResourceSlot[],
  ): ServiceProps {
    const {
      tenantId,
      price,
      durationMinutes,
      loyaltyPointsValue,
      requiresPickupAddress = false,
      isActive = true,
      description,
      bookingModel = 'APPOINTMENT',
    } = input;
    const isSession = bookingModel === 'SESSION';
    const now = new Date();
    return {
      id: uuidv7(),
      tenantId,
      name: normalizedName,
      description: normalizeOptionalText(description),
      price,
      durationMinutes,
      loyaltyPointsValue,
      requiresPickupAddress,
      isActive,
      createdAt: now,
      updatedAt: now,
      bookingModel,
      resourceRequirements: [],
      // null = inherit the tenant's current serviceBufferMinutes (UC-053, TD51-S00) — never a
      // creation-time snapshot of it.
      bufferAfterMinutes: null,
      legs: null,
      classResourceSlots: isSession ? classResourceSlots : null,
      bookingPolicy: defaultServiceBookingPolicyProps(),
      ...defaultServicePublicPageProps(),
    };
  }

  static create(input: CreateServiceProps): Service {
    const {
      tenantId,
      name,
      price,
      durationMinutes,
      loyaltyPointsValue,
      bookingModel = 'APPOINTMENT',
      classResourceSlots = [],
      activeResourceIdsByType = new Map(),
    } = input;
    if (!tenantId) throw new TenantIdRequiredError();
    const normalizedName = Service.validateFields(name, price, durationMinutes, loyaltyPointsValue);
    // requireForSession=false — a brand-new SESSION service may be created with an empty resource
    // pool (validated prototype + UC-056 step 3: pool/schedule config is a Cluster 4/M24 Turmas
    // capability, not this milestone's). Still rejects a non-empty pool on a non-SESSION create.
    assertClassResourceSlotsMatchBookingModel(bookingModel, classResourceSlots, false);
    // Same eligibility checklist as UC-050's flat case (UC-056 step 3, docs/DOMAIN_MODEL.md), except
    // that a slot type cannot repeat: duplicate-type rejection plus "each eligibleResourceIds entry
    // is an active resource of the matching type." No-ops on an empty pool.
    assertClassResourceSlotsAvailable(classResourceSlots, activeResourceIdsByType);
    return new Service(Service.buildCreateProps(input, normalizedName, classResourceSlots), true);
  }

  static reconstitute(props: ServiceProps): Service {
    return new Service(props, false);
  }

  update(
    name: string,
    description: string | null,
    price: Money,
    durationMinutes: number,
    loyaltyPointsValue: number,
    requiresPickupAddress: boolean,
  ): void {
    if (!this.props.isActive) throw new ServiceDeactivatedError();
    const normalizedName = Service.validateFields(name, price, durationMinutes, loyaltyPointsValue);

    this.props.name = normalizedName;
    this.props.description = normalizeOptionalText(description);
    this.props.price = price;
    // A legged service's length is its legs' span (UC-052), recomputed here rather than taken from
    // the caller so a rename or price edit can never reintroduce a duration that disagrees with
    // the legs — the booking line, the line-to-line cursor and totalDurationMins all read it.
    this.props.durationMinutes =
      this.props.legs === null ? durationMinutes : computeLegsTotalSpanMinutes(this.props.legs);
    this.props.loyaltyPointsValue = loyaltyPointsValue;
    this.props.requiresPickupAddress = requiresPickupAddress;
    this.props.updatedAt = new Date();
  }

  // Rejects (409) rather than auto-clearing legs — legged→flat isn't a supported transition via
  // this endpoint, asymmetric with setLegs() below (UC-050/051 A2 vs. UC-052 step 3).
  // activeResourceIdsByType is resolved by the caller (IResourceRepository.findByTenant).
  setResourceRequirements(
    inputs: CreateResourceRequirementProps[],
    activeResourceIdsByType: ActiveResourceIdsByType,
  ): void {
    if (this.props.bookingModel !== 'APPOINTMENT') {
      throw new BookingServiceBookingModelMismatchError(this.props.id);
    }
    if (this.props.legs !== null) throw new BookingServiceHasLegsError(this.props.id);
    const requirements = reconcileRequirements(inputs, this.props.resourceRequirements);
    assertResourceRequirementsAvailable(requirements, activeResourceIdsByType);
    this.props.resourceRequirements = requirements;
    this.props.updatedAt = new Date();
    this.childrenDirty = true;
  }

  setLegs(inputs: ServiceLegInput[], activeResourceIdsByType: ActiveResourceIdsByType): number {
    if (this.props.bookingModel !== 'APPOINTMENT') {
      throw new BookingServiceBookingModelMismatchError(this.props.id);
    }
    if (inputs.length < 2) throw new BookingServiceLegsTooFewError();
    if (this.props.bookingPolicy.durationPolicy === 'CUSTOMER_SELECTED') {
      throw new BookingServiceLegsCustomDurationConflictError(this.props.id);
    }
    const legIndexes = inputs.map((leg) => leg.legIndex);
    if (new Set(legIndexes).size !== legIndexes.length) {
      throw new ServiceLegInvalidError('duplicate-leg-index');
    }
    const legs = reconcileLegs(inputs, this.props.legs ?? []);
    for (const leg of legs) {
      assertResourceRequirementsAvailable(
        leg.resourceRequirements,
        activeResourceIdsByType,
        `legs.${leg.legIndex}.resourceRequirements`,
      );
    }
    // Stored in legIndex order (not submission order) so this in-memory aggregate always agrees
    // with what a reload would return — the mapper's own read path sorts by legIndex
    // (typeorm-service.mapper.ts), and setLegs() only rejects duplicate indexes, never out-of-
    // order ones, so the caller's array order can't be trusted as itinerary order.
    const orderedLegs = [...legs].sort((a, b) => a.legIndex - b.legIndex);
    const totalSpanMinutes = computeLegsTotalSpanMinutes(orderedLegs);
    this.props.legs = orderedLegs;
    // The persisted duration IS the span: every booking line copies `durationMinutes`, and the
    // availability/occupancy cursor advances by it between lines of one booking.
    this.props.durationMinutes = totalSpanMinutes;
    this.props.resourceRequirements = [];
    this.props.bufferAfterMinutes = null;
    this.props.updatedAt = new Date();
    this.childrenDirty = true;
    return totalSpanMinutes;
  }

  // null clears the override (restores inheritance from the tenant default); 0 is an explicit
  // no-buffer override.
  setBufferAfterMinutes(bufferAfterMinutes: number | null): void {
    if (this.props.bookingModel !== 'APPOINTMENT') {
      throw new BookingServiceBookingModelMismatchError(this.props.id);
    }
    if (this.props.legs !== null) throw new BookingServiceHasLegsError(this.props.id);
    if (bufferAfterMinutes !== null && bufferAfterMinutes < 0) {
      throw new ServiceBufferAfterMinutesInvalidError();
    }
    this.props.bufferAfterMinutes = bufferAfterMinutes;
    this.props.updatedAt = new Date();
  }

  // UC-055. Takes a fully-resolved policy object (the use case merges input-vs-current per field
  // before calling this, same separation as update()'s resolved-args pattern above).
  setBookingPolicy(policy: ServiceBookingPolicyProps): void {
    if (this.props.bookingModel !== 'APPOINTMENT') {
      throw new BookingServiceBookingConfigModelMismatchError(this.props.id);
    }
    const normalized = Service.normalizeBookingPolicy(policy);
    if (this.props.legs !== null && normalized.durationPolicy === 'CUSTOMER_SELECTED') {
      throw new BookingServiceLegsCustomDurationConflictError(this.props.id);
    }
    if (normalized.durationPolicy === 'CUSTOMER_SELECTED' && normalized.pricingPolicy === 'FIXED') {
      throw new ServiceDurationPolicyRequiresPricingError();
    }
    Service.validateBookingPolicyCompleteness(normalized);
    this.props.bookingPolicy = normalized;
    this.props.updatedAt = new Date();
  }

  // Split out of setBookingPolicy() to stay under docs/CODE_STANDARDS.md's function-length
  // limit. Clears detail fields that are meaningless under the resolved policy's own governing
  // field (docs/DOMAIN_MODEL.md: "the four [duration] fields... are meaningless (null) unless
  // durationPolicy=CUSTOMER_SELECTED") — matches changeBookingModel()'s own clear-on-switch
  // convention for the same class of mutual-exclusivity invariant, so a PATCH that switches a
  // policy back to FIXED never silently carries a stale CUSTOMER_SELECTED-era value forward.
  private static normalizeBookingPolicy(
    policy: ServiceBookingPolicyProps,
  ): ServiceBookingPolicyProps {
    const normalized = { ...policy };
    if (normalized.durationPolicy === 'FIXED') {
      normalized.durationMinMinutes = null;
      normalized.durationMaxMinutes = null;
      normalized.durationIncrementMinutes = null;
    }
    if (normalized.pricingPolicy === 'FIXED') {
      normalized.pricingIncrementMinutes = null;
      normalized.pricePerIncrementAmount = null;
      // docs/DOMAIN_MODEL.md: "optional floor applied after the per-increment calculation" —
      // meaningless outside PER_TIME_INCREMENT, same as the two fields above.
      normalized.minimumChargeAmount = null;
    }
    return normalized;
  }

  // Split out of setBookingPolicy() to stay under docs/CODE_STANDARDS.md's function-length
  // limit. Validates the fully-resolved, normalized policy snapshot (not the raw PATCH body —
  // see ServiceBookingPolicyInvalidError's own comment for why this can't live in Zod).
  private static validateBookingPolicyCompleteness(policy: ServiceBookingPolicyProps): void {
    if (
      policy.durationMinMinutes !== null &&
      policy.durationMaxMinutes !== null &&
      policy.durationMaxMinutes < policy.durationMinMinutes
    ) {
      throw new ServiceBookingPolicyInvalidError('duration-range-invalid');
    }
    if (
      policy.pricingPolicy === 'PER_TIME_INCREMENT' &&
      (policy.pricingIncrementMinutes === null || policy.pricePerIncrementAmount === null)
    ) {
      throw new ServiceBookingPolicyInvalidError('pricing-increment-details-required');
    }
    if (
      policy.durationPolicy === 'CUSTOMER_SELECTED' &&
      (policy.durationMinMinutes === null ||
        policy.durationMaxMinutes === null ||
        policy.durationIncrementMinutes === null)
    ) {
      throw new ServiceBookingPolicyInvalidError('custom-duration-details-required');
    }
    // docs/DOMAIN_MODEL.md: "pricingPolicy... PER_TIME_INCREMENT requires CUSTOMER_SELECTED"
    // — the reverse direction of the CUSTOMER_SELECTED-requires-non-FIXED-pricing check above
    // (ServiceDurationPolicyRequiresPricingError), not the same invariant restated.
    if (
      policy.pricingPolicy === 'PER_TIME_INCREMENT' &&
      policy.durationPolicy !== 'CUSTOMER_SELECTED'
    ) {
      throw new ServiceBookingPolicyInvalidError('per-time-increment-requires-custom-duration');
    }
  }

  // Compare-before-validate (CLAUDE.md §8): resubmitting the current value is always a no-op,
  // even with booking history. hasBookingHistory is resolved by the caller (existsByServiceId).
  // Switching model normalizes the fields that only apply to the other model (mutual-exclusivity
  // invariant, docs/DOMAIN_MODEL.md) — never leaves a stale resourceRequirements/legs/buffer
  // behind on a SESSION service, nor a stale classResourceSlots behind on an APPOINTMENT one, nor
  // a stale bookingPolicy (APPOINTMENT-only, M22-S02) behind on a SESSION one. Resetting
  // bookingPolicy only needs to happen on the -> SESSION transition: setBookingPolicy() itself
  // rejects any call on a SESSION service, so it can never drift from defaults while SESSION —
  // by the time a service switches back to APPOINTMENT, it's already at defaults.
  // classResourceSlots/activeResourceIdsByType are only meaningful when converting TO SESSION —
  // same shape as create()'s identical params, resolved by the caller (IResourceRepository.
  // findByTenant). A conversion to SESSION always requires slots supplied in the same call, since
  // there is no separate slot-management endpoint this milestone.
  changeBookingModel(
    bookingModel: ServiceBookingModel,
    hasBookingHistory: boolean,
    classResourceSlots: ClassResourceSlot[] = [],
    activeResourceIdsByType: ActiveResourceIdsByType = new Map(),
  ): void {
    if (bookingModel === this.props.bookingModel) return;
    if (hasBookingHistory) throw new BookingServiceBookingModelImmutableError(this.props.id);
    assertClassResourceSlotsMatchBookingModel(bookingModel, classResourceSlots);
    if (bookingModel === 'SESSION') {
      assertClassResourceSlotsAvailable(classResourceSlots, activeResourceIdsByType);
    }
    this.props.bookingModel = bookingModel;
    if (bookingModel === 'SESSION') {
      this.props.resourceRequirements = [];
      this.props.legs = null;
      this.props.bufferAfterMinutes = null;
      this.props.classResourceSlots = classResourceSlots;
      this.props.bookingPolicy = defaultServiceBookingPolicyProps();
    } else {
      this.props.classResourceSlots = null;
    }
    this.props.updatedAt = new Date();
    this.childrenDirty = true;
  }

  // TD56-S03. A null profile clears the stored content; the slug and the published flag are
  // independent of it. None of the three public-page setters needs the service to be active: like
  // the booking policy, the page can be prepared while a service is switched off (the public read
  // simply returns nothing for an inactive service).
  setPublicProfile(profile: ServicePublicProfile | null): void {
    this.props.publicProfile = profile;
    this.props.updatedAt = new Date();
  }

  // The slug is fixed by the first publish — republishing after an unpublish, or after a rename,
  // keeps the URL the service already had. `slugForFirstPublish` is ignored once one exists.
  publishPublicPage(slugForFirstPublish: ServicePublicSlug): void {
    this.props.publicSlug ??= slugForFirstPublish;
    this.props.publicPagePublished = true;
    this.props.updatedAt = new Date();
  }

  unpublishPublicPage(): void {
    this.props.publicPagePublished = false;
    this.props.updatedAt = new Date();
  }

  deactivate(): void {
    this.props.isActive = false;
    this.props.updatedAt = new Date();
  }

  activate(): void {
    this.props.isActive = true;
    this.props.updatedAt = new Date();
  }
}
