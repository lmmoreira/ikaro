import { SelectQueryBuilder } from 'typeorm';
import { ChargeEntity } from '../entities/charge.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';

/**
 * M27-S03b: the one exclusion every cross-tenant charge job selector applies, so a tenant whose
 * purge was requested is never charged, reminded or reconciled again by a Billing job. A correlated
 * `NOT EXISTS` on the tenant's subscription, which carries `purge_requested_at` (set once, never
 * cleared). The probe is served by the subscription's tenant key and the purge-marked rows are
 * few (`IDX_billing_subscriptions_purge_requested_at` is partial on them); the builder's own
 * partial-index predicates stay literal, so each selector still uses its own index.
 *
 * It filters inside the selection, never after it: an excluded tenant leaves the keyset page, so a
 * head-only `LIMIT` cannot starve the rows behind it. The query's charge alias must be `c`.
 * Call it after the builder's `where()` (a later `where()` would replace this condition).
 */
export function excludePurgeRequested(
  query: SelectQueryBuilder<ChargeEntity>,
): SelectQueryBuilder<ChargeEntity> {
  return query.andWhere((qb) => {
    const purging = qb
      .subQuery()
      .select('1')
      .from(SubscriptionEntity, 'ps')
      .where('ps.tenantId = c.tenantId')
      .andWhere('ps.purgeRequestedAt IS NOT NULL')
      .getQuery();
    return `NOT EXISTS ${purging}`;
  });
}
