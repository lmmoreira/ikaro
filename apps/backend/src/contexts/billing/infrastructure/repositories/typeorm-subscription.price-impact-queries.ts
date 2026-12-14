import { EntityManager, In } from 'typeorm';
import type { PriceKey } from '../../application/ports/subscription-repository.port';
import type { Subscription } from '../../domain/subscription.aggregate';
import { SubscriptionItemEntity } from '../entities/subscription-item.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { subscriptionToDomain } from './typeorm-subscription.mapper';

// The operator's price change (UC-112) reads across tenants, like `listSummaries`: one row per
// subscription of one country, driven by an operator request, never a per-request path. Both reads
// therefore need no standalone index; the country filter and the open-ended item probe are served by
// the existing subscription and `(tenant_id, subscription_id)` item indexes.

const AFFECTED_STATUSES = ['TRIALING', 'ACTIVE', 'PAST_DUE'];

// The EXISTS probe: an open-ended item of the subscription for one of the changed prices.
function openItemForKeysProbe(
  manager: EntityManager,
  keys: readonly PriceKey[],
): { sql: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  const keyClauses = keys.map((key, index) => {
    params[`feature${index}`] = key.featureKey;
    params[`tier${index}`] = key.tier;
    return `(i.featureKey = :feature${index} AND i.tier = :tier${index})`;
  });
  const probe = manager
    .createQueryBuilder(SubscriptionItemEntity, 'i')
    .select('1')
    .where('i.tenantId = s.tenantId')
    .andWhere('i.subscriptionId = s.id')
    .andWhere('i.endsAt IS NULL')
    .andWhere(`(${keyClauses.join(' OR ')})`);
  return { sql: probe.getQuery(), params };
}

/**
 * A page of the subscriptions a price change reaches, as aggregates: non-exempt, `TRIALING` /
 * `ACTIVE` / `PAST_DUE`, in the country, with an open-ended item (`ends_at IS NULL`) for one of the
 * changed prices. Keyset by tenant id, so a caller pages until a page comes back short.
 */
export async function listSubscriptionsAffectedByPriceChange(
  manager: EntityManager,
  query: {
    countryCode: string;
    keys: readonly PriceKey[];
    afterTenantId?: string;
    limit: number;
  },
): Promise<Subscription[]> {
  if (query.keys.length === 0) return [];
  const probe = openItemForKeysProbe(manager, query.keys);
  const builder = manager
    .createQueryBuilder(SubscriptionEntity, 's')
    .where('s.countryCode = :country', { country: query.countryCode })
    .andWhere('s.status IN (:...statuses)', { statuses: AFFECTED_STATUSES })
    .andWhere('NOT s.exempt')
    .andWhere('s.purgeRequestedAt IS NULL')
    .andWhere(`EXISTS (${probe.sql})`)
    .setParameters(probe.params);
  if (query.afterTenantId) builder.andWhere('s.tenantId > :after', { after: query.afterTenantId });
  const rows = await builder.orderBy('s.tenantId', 'ASC').limit(query.limit).getMany();
  if (rows.length === 0) return [];

  const items = await manager.find(SubscriptionItemEntity, {
    where: {
      tenantId: In(rows.map((row) => row.tenantId)),
      subscriptionId: In(rows.map((row) => row.id)),
    },
    order: { startsAt: 'ASC', id: 'ASC' },
  });
  return rows.map((row) =>
    subscriptionToDomain(
      row,
      items.filter((item) => item.subscriptionId === row.id),
    ),
  );
}

/**
 * The distinct prices (`featureKey`, `tier`) that a non-exempt subscription of the country still
 * holds as an open-ended item, whatever its status (a suspended tenant renews at reactivation). The
 * adjust run keeps a hidden price in its batch only while one of these uses it.
 */
export async function listUsedPriceKeys(
  manager: EntityManager,
  countryCode: string,
): Promise<PriceKey[]> {
  const rows = await manager
    .createQueryBuilder(SubscriptionItemEntity, 'i')
    .innerJoin(SubscriptionEntity, 's', 's.tenantId = i.tenantId AND s.id = i.subscriptionId')
    .select('i.featureKey', 'featureKey')
    .addSelect('i.tier', 'tier')
    .distinct(true)
    .where('s.countryCode = :country', { country: countryCode })
    .andWhere('NOT s.exempt')
    .andWhere('s.purgeRequestedAt IS NULL')
    .andWhere('i.endsAt IS NULL')
    .orderBy('i.featureKey', 'ASC')
    .addOrderBy('i.tier', 'ASC')
    .getRawMany<PriceKey>();
  return rows;
}
