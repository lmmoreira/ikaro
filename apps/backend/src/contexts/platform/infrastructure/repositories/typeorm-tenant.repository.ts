import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, QueryFailedError, Repository } from 'typeorm';
import { drainDomainEvents } from '../../../../shared/infrastructure/outbox/drain-domain-events';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { escapeLikePattern } from '../../../../shared/utils/escape-like-pattern';
import { toDate } from '../../../../shared/utils/date';
import { Slug } from '../../../../shared/value-objects/slug.vo';
import { SlugAlreadyTakenError } from '../../domain/errors/platform-domain.error';
import {
  ITenantRepository,
  TenantAgeCursor,
  TenantFilters,
} from '../../application/ports/tenant-repository.port';
import { Tenant } from '../../domain/tenant.aggregate';
import { TenantSettings } from '../../domain/value-objects/tenant-settings.vo';
import { TenantEntity } from '../entities/tenant.entity';
import { buildTenantsCreatedBeforeQuery } from './typeorm-tenant.age-query';

@Injectable()
export class TypeOrmTenantRepository implements ITenantRepository {
  constructor(
    @InjectRepository(TenantEntity)
    private readonly repo: Repository<TenantEntity>,
    @Inject(OUTBOX_PUBLISHER)
    private readonly outboxPublisher: IOutboxPublisher,
  ) {}

  async findBySlug(slug: string): Promise<Tenant | null> {
    const entity = await this.repo.findOne({ where: { slug } });
    return entity ? this.toDomain(entity) : null;
  }

  async findById(id: string): Promise<Tenant | null> {
    const entity = await this.repo.findOne({ where: { id } });
    if (!entity) return null;
    return this.toDomain(entity);
  }

  async findByIdForUpdate(id: string): Promise<Tenant | null> {
    const manager = getActiveEntityManager();
    if (!manager) {
      throw new Error('findByIdForUpdate must be called inside an active transaction');
    }
    const entity = await manager.findOne(TenantEntity, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? this.toDomain(entity) : null;
  }

  async delete(tenantId: string): Promise<string | null> {
    const manager = getActiveEntityManager();
    if (!manager) {
      throw new Error('Deleting a tenant must run inside ITransactionManager.run()');
    }
    const result = (await manager.query(
      'DELETE FROM "platform"."tenants" WHERE "id" = $1 RETURNING "slug"',
      [tenantId],
    )) as Array<{ slug: string }> | [Array<{ slug: string }>, number];
    // A transactional EntityManager can return DELETE … RETURNING as [rows, rowCount].
    const rows = Array.isArray(result[0]) ? result[0] : (result as Array<{ slug: string }>);
    return rows[0]?.slug ?? null;
  }

  async save(tenant: Tenant): Promise<void> {
    const entity = this.toEntity(tenant);
    const manager = getActiveEntityManager();
    try {
      if (manager) {
        await manager.save(TenantEntity, entity);
      } else {
        await this.repo.save(entity);
      }
    } catch (err) {
      if (
        err instanceof QueryFailedError &&
        (err as QueryFailedError & { code: string }).code === '23505'
      ) {
        throw new SlugAlreadyTakenError(tenant.slug.value);
      }
      throw err;
    }
    await drainDomainEvents(tenant, this.outboxPublisher);
  }

  async findByIds(ids: string[]): Promise<Tenant[]> {
    if (ids.length === 0) return [];
    const entities = await this.repo.findBy({ id: In(ids) });
    return entities.map((e) => this.toDomain(e));
  }

  async findMany(filters: TenantFilters = {}): Promise<Tenant[]> {
    if (filters.ids?.length === 0) return [];
    const query = this.repo.createQueryBuilder('tenant').orderBy('tenant.createdAt', 'ASC');

    if (filters.ids) query.andWhere('tenant.id IN (:...ids)', { ids: filters.ids });
    if (filters.name) {
      query.andWhere('tenant.name ILIKE :name', {
        name: `%${escapeLikePattern(filters.name)}%`,
      });
    }
    if (filters.slug) query.andWhere('tenant.slug = :slug', { slug: filters.slug });
    if (filters.limit !== undefined) query.take(filters.limit);
    if (filters.offset !== undefined) query.skip(filters.offset);

    const entities = await query.getMany();
    return entities.map((e) => this.toDomain(e));
  }

  async findAll(): Promise<Tenant[]> {
    const entities = await this.repo.find();
    return entities.map((e) => this.toDomain(e));
  }

  async findCreatedBefore(cutoff: Date, limit: number, after?: TenantAgeCursor): Promise<Tenant[]> {
    const entities = await buildTenantsCreatedBeforeQuery(
      this.repo,
      cutoff,
      limit,
      after,
    ).getMany();
    return entities.map((e) => this.toDomain(e));
  }

  async existsBySlug(slug: string): Promise<boolean> {
    return this.repo.existsBy({ slug });
  }

  private toDomain(entity: TenantEntity): Tenant {
    return Tenant.reconstitute({
      id: entity.id,
      name: entity.name,
      slug: Slug.create(entity.slug),
      settings: TenantSettings.reconstitute(entity.settings),
      createdAt: toDate(entity.createdAt),
      updatedAt: toDate(entity.updatedAt),
    });
  }

  private toEntity(tenant: Tenant): TenantEntity {
    const entity = new TenantEntity();
    entity.id = tenant.id;
    entity.name = tenant.name;
    entity.slug = tenant.slug.value;
    entity.settings = tenant.settings.toJSON();
    entity.createdAt = tenant.createdAt;
    entity.updatedAt = tenant.updatedAt;
    return entity;
  }
}
