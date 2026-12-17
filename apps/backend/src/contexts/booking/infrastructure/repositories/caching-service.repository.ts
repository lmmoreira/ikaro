import { Inject, Injectable } from '@nestjs/common';
import { CACHE_PORT, CachePort } from '../../../../shared/ports/cache.port';
import { scheduleAfterCommit } from '../../../../shared/infrastructure/transaction-context';
import { Money } from '../../../../shared/value-objects/money';
import { toDate } from '../../../../shared/utils/date';
import {
  IServiceRepository,
  ServiceFilters,
  ServiceStatusFilter,
} from '../../application/ports/service-repository.port';
import { ClassResourceSlot, ClassResourceSlotProps } from '../../domain/class-resource-slot';
import { ResourceRequirement, ResourceRequirementProps } from '../../domain/resource-requirement';
import { Service, ServiceBookingModel } from '../../domain/service.aggregate';
import { ServiceLeg, ServiceLegReconstituteProps } from '../../domain/service-leg';
import {
  ServicePublicProfile,
  ServicePublicProfileProps,
} from '../../domain/service-public-profile.vo';
import { ServicePublicSlug } from '../../domain/service-public-slug.vo';
import { ServiceBookingPolicyProps } from '../../domain/service.types';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { TypeOrmServiceRepository } from './typeorm-service.repository';

type ServiceCacheRecord = {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  priceAmount: string;
  priceCurrency: string;
  durationMinutes: number;
  loyaltyPointsValue: number;
  requiresPickupAddress: boolean;
  isActive: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  bookingModel: ServiceBookingModel;
  resourceRequirements: ResourceRequirementProps[];
  bufferAfterMinutes: number | null;
  legs: ServiceLegReconstituteProps[] | null;
  classResourceSlots: ClassResourceSlotProps[] | null;
  bookingPolicy: ServiceBookingPolicyProps;
  publicPagePublished: boolean;
  publicSlug: string | null;
  publicProfile: ServicePublicProfileProps | null;
};

const CACHEABLE_STATUSES: ServiceStatusFilter[] = ['ACTIVE', 'INACTIVE', 'ANY'];

@Injectable()
export class CachingServiceRepository implements IServiceRepository {
  private static readonly CACHE_TTL_MS = 60_000;
  // v6 (TD72-S00): cache records now carry each requirement's and leg's id and the requirement's
  // label — bumped so no v5 entry (missing them) is ever read back with them undefined.
  // v5 (TD56-S03): cache records now also carry publicPagePublished/publicSlug/publicProfile —
  // bumped so no v4 entry (missing these fields) is ever read back with them silently undefined
  // during a rolling deploy. Same discipline as the earlier bumps below.
  // v4 (M22-S02): cache records now also carry bookingPolicy (defaultApprovalMode/
  // manualHoldMinutes/duration+pricing policy fields/etc) — bumped so no v3 entry (missing this
  // field) is ever read back with it silently undefined during the rollout. Same discipline as
  // the v1->v2 and v2->v3 bumps above.
  // v3 (M22-S01): cache records now carry bookingModel/resourceRequirements/bufferAfterMinutes/
  // legs/classResourceSlots — bumped so no v2 entry (missing these fields) is ever read back
  // with them silently undefined during the rollout. Same discipline as the v1->v2 bump above.
  private static readonly CACHE_KEY_PREFIX = 'booking:service:v6:';
  private readonly logger = new AppLogger(CachingServiceRepository.name);

  constructor(
    // Explicit @Inject(TypeOrmServiceRepository) — required now that the parameter's static type
    // is the IServiceRepository interface: interfaces are erased at runtime, so Nest's constructor
    // reflection alone can't infer a token from an interface-typed parameter (PR #373 review,
    // Codex — the concrete class stays the real DI token; the interface type only widens what a
    // test can substitute here, e.g. InMemoryServiceRepository).
    @Inject(TypeOrmServiceRepository) private readonly repo: IServiceRepository,
    @Inject(CACHE_PORT) private readonly cache: CachePort,
  ) {}

  async findById(id: string, tenantId: string): Promise<Service | null> {
    return this.repo.findById(id, tenantId);
  }

  async findByIds(ids: string[], tenantId: string): Promise<Service[]> {
    return this.repo.findByIds(ids, tenantId);
  }

  // Pass-through — a single indexed lookup by the unique (tenant_id, public_slug) index (TD56-S03).
  async findByPublicSlug(slug: string, tenantId: string): Promise<Service | null> {
    return this.repo.findByPublicSlug(slug, tenantId);
  }

  // Pass-through — a single indexed existence probe, nothing worth caching.
  async existsById(id: string, tenantId: string): Promise<boolean> {
    return this.repo.existsById(id, tenantId);
  }

  // Pass-through — one narrow indexed read of a value a manager can change at any time, so it
  // always reflects the current service policy (the cancel check must never use a stale window).
  async findCancellationWindowOverrides(
    ids: string[],
    tenantId: string,
  ): Promise<Map<string, number | null>> {
    return this.repo.findCancellationWindowOverrides(ids, tenantId);
  }

  // Pass-through, same as findById()/findByIds() above — a real row lock must always bypass
  // this decorator's cache entirely (docs/ENGINEERING_RULES_BACKEND.md's race-condition primitive 2).
  async findByIdForUpdate(id: string, tenantId: string): Promise<Service | null> {
    return this.repo.findByIdForUpdate(id, tenantId);
  }

  // Pass-through — same reasoning as findByIdForUpdate() above.
  async lockBookingModels(
    ids: string[],
    tenantId: string,
  ): Promise<Map<string, ServiceBookingModel>> {
    return this.repo.lockBookingModels(ids, tenantId);
  }

  // Only the unfiltered, status-only shape is cached — the exact call every real hot-path caller
  // makes (public hotsite/chatbot: status 'ACTIVE'; staff dashboard list: status 'ANY'). Same
  // selective scope CachingTenantRepository already uses (caches findById only, bypasses
  // findMany/filtered reads) — a search or specific `ids` filter always bypasses the cache and
  // hits Postgres directly, never cached.
  async findAllByTenant(tenantId: string, filters: ServiceFilters = {}): Promise<Service[]> {
    const cacheKey = this.cacheableKey(tenantId, filters);
    if (!cacheKey) {
      return this.repo.findAllByTenant(tenantId, filters);
    }

    const cached = await this.readCache(cacheKey);
    if (cached) {
      return cached.map((record) => this.toDomain(record));
    }

    const services = await this.repo.findAllByTenant(tenantId, filters);
    await this.writeCache(
      cacheKey,
      services.map((service) => this.toCacheRecord(service)),
    );
    return services;
  }

  async save(service: Service): Promise<void> {
    await this.repo.save(service);
    await scheduleAfterCommit(() => this.invalidateCache(service.tenantId));
  }

  private cacheableKey(tenantId: string, filters: ServiceFilters): string | null {
    if (filters.ids?.length || filters.search || !filters.status) return null;
    return this.cacheKey(tenantId, filters.status);
  }

  private cacheKey(tenantId: string, status: ServiceStatusFilter): string {
    return `${CachingServiceRepository.CACHE_KEY_PREFIX}${tenantId}:${status}`;
  }

  private async readCache(key: string): Promise<ServiceCacheRecord[] | null> {
    try {
      return (await this.cache.get<ServiceCacheRecord[]>(key)) ?? null;
    } catch (err) {
      this.logger.warn(`Cache read failed for ${key}: ${this.describeCacheError(err)}`);
      return null;
    }
  }

  private async writeCache(key: string, records: ServiceCacheRecord[]): Promise<void> {
    try {
      await this.cache.set(key, records, CachingServiceRepository.CACHE_TTL_MS);
    } catch (err) {
      this.logger.warn(`Cache write failed for ${key}: ${this.describeCacheError(err)}`);
    }
  }

  private async invalidateCache(tenantId: string): Promise<void> {
    try {
      await Promise.all(
        CACHEABLE_STATUSES.map((status) => this.cache.del(this.cacheKey(tenantId, status))),
      );
    } catch (err) {
      this.logger.warn(
        `Cache invalidation failed for tenant ${tenantId}: ${this.describeCacheError(err)}`,
      );
    }
  }

  private describeCacheError(err: unknown): string {
    if (err instanceof Error) {
      return err.message;
    }

    return String(err);
  }

  private toDomain(record: ServiceCacheRecord): Service {
    return Service.reconstitute({
      id: record.id,
      tenantId: record.tenantId,
      name: record.name,
      description: record.description,
      price: Money.from(record.priceAmount, record.priceCurrency),
      durationMinutes: record.durationMinutes,
      loyaltyPointsValue: record.loyaltyPointsValue,
      requiresPickupAddress: record.requiresPickupAddress,
      isActive: record.isActive,
      createdAt: toDate(record.createdAt),
      updatedAt: toDate(record.updatedAt),
      bookingModel: record.bookingModel,
      resourceRequirements: record.resourceRequirements.map((r) =>
        ResourceRequirement.reconstitute(r),
      ),
      bufferAfterMinutes: record.bufferAfterMinutes,
      legs: record.legs ? record.legs.map((l) => ServiceLeg.reconstitute(l)) : null,
      classResourceSlots: record.classResourceSlots
        ? record.classResourceSlots.map((s) => ClassResourceSlot.reconstitute(s))
        : null,
      bookingPolicy: record.bookingPolicy,
      publicPagePublished: record.publicPagePublished,
      publicSlug:
        record.publicSlug === null ? null : ServicePublicSlug.reconstitute(record.publicSlug),
      publicProfile:
        record.publicProfile === null
          ? null
          : ServicePublicProfile.reconstitute(record.publicProfile),
    });
  }

  private toCacheRecord(service: Service): ServiceCacheRecord {
    return {
      id: service.id,
      tenantId: service.tenantId,
      name: service.name,
      description: service.description,
      priceAmount: service.price.amount.toFixed(2),
      priceCurrency: service.price.currency,
      durationMinutes: service.durationMinutes,
      loyaltyPointsValue: service.loyaltyPointsValue,
      requiresPickupAddress: service.requiresPickupAddress,
      isActive: service.isActive,
      createdAt: service.createdAt,
      updatedAt: service.updatedAt,
      bookingModel: service.bookingModel,
      resourceRequirements: service.resourceRequirements.map((r) => r.toJSON()),
      bufferAfterMinutes: service.bufferAfterMinutes,
      legs: service.legs ? service.legs.map((l) => l.toJSON()) : null,
      classResourceSlots: service.classResourceSlots
        ? service.classResourceSlots.map((s) => s.toJSON())
        : null,
      bookingPolicy: service.bookingPolicy,
      publicPagePublished: service.publicPagePublished,
      publicSlug: service.publicSlug?.value ?? null,
      publicProfile: service.publicProfile?.toJSON() ?? null,
    };
  }
}
