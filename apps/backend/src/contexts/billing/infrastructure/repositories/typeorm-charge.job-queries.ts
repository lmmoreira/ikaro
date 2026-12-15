import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import type {
  AmbiguousCreationRef,
  ListChargesQuery,
  OverdueChargeRef,
  PendingCreationRef,
} from '../../application/ports/charge-repository.port';
import { PROVIDER_CREATION_LEASE_MINUTES } from '../../domain/billing-constants';
import { ChargeEntity } from '../entities/charge.entity';
import { excludePurgeRequested } from './typeorm-charge.purge-filter';
import { afterAmbiguousCreation, afterPendingCreation } from './typeorm-charge.sql';

// The cross-tenant job selectors of the charge repository (no tenant: ids only), each served by its
// own standalone partial index on `billing.charges`. The builders are exported so the integration
// specs can `EXPLAIN` the exact SQL that runs; the repository only adds `getRawMany()`.

const OPEN_STATUSES = ['PENDING', 'OVERDUE'];

function refQuery(repo: Repository<ChargeEntity>): SelectQueryBuilder<ChargeEntity> {
  return repo.createQueryBuilder('c').select('c.tenantId', 'tenantId').addSelect('c.id', 'id');
}

/** The manager's charge history page (`IDX_billing_charges_history`): tenant-scoped, newest due date first. */
export function buildPageQuery(
  manager: EntityManager,
  tenantId: string,
  query: ListChargesQuery,
): SelectQueryBuilder<ChargeEntity> {
  return manager
    .createQueryBuilder(ChargeEntity, 'c')
    .where('c.tenantId = :tenantId', { tenantId })
    .orderBy('c.dueDate', 'DESC')
    .addOrderBy('c.id', 'DESC')
    .take(query.limit)
    .skip(query.offset);
}

export function buildPendingCreationQuery(
  repo: Repository<ChargeEntity>,
  now: Date,
  limit: number,
  after?: PendingCreationRef,
): SelectQueryBuilder<ChargeEntity> {
  const query = refQuery(repo)
    .addSelect('c.providerCreationLastAttemptAt', 'lastAttemptAt')
    .where('c.status IN (:...statuses)', { statuses: OPEN_STATUSES })
    .andWhere(`c.providerCreationStatus = 'PENDING' AND c.providerChargeId IS NULL`)
    .andWhere(
      `(c.providerCreationLastAttemptAt IS NULL OR c.providerCreationLastAttemptAt < :cutoff)`,
      { cutoff: new Date(now.getTime() - PROVIDER_CREATION_LEASE_MINUTES * 60_000) },
    );
  excludePurgeRequested(query);
  if (after) query.andWhere(...afterPendingCreation(after));
  return query
    .orderBy('c.providerCreationLastAttemptAt', 'ASC', 'NULLS FIRST')
    .addOrderBy('c.id', 'ASC')
    .limit(limit);
}

/**
 * The status sweep's rule 1 selector (UC-115, M26-S06): `PENDING` charges whose payer has a
 * payment link (`provider_creation_status = 'READY'`: a charge held for a missing billing address
 * or not yet accepted by the provider is not overdue, because nobody could pay it) and whose due
 * date is on or before the caller's UTC date. Served by `IDX_billing_charges_open (status,
 * due_date) WHERE status IN ('PENDING','OVERDUE')`: `status = 'PENDING'` is a literal so the
 * planner can prove the partial index, and the `READY` filter is residual. A keyset page on
 * `(due_date, id)`, because a charge the sweep skips stays selected.
 */
export function buildOverdueCandidatesQuery(
  repo: Repository<ChargeEntity>,
  dueOnOrBefore: string,
  limit: number,
  after?: OverdueChargeRef,
): SelectQueryBuilder<ChargeEntity> {
  const query = refQuery(repo)
    // A raw `date` column is not turned into the entity's string here, so it is cast.
    .addSelect('CAST(c.dueDate AS text)', 'dueDate')
    .where("c.status = 'PENDING'")
    .andWhere("c.providerCreationStatus = 'READY'")
    .andWhere('c.dueDate <= :dueOnOrBefore', { dueOnOrBefore });
  excludePurgeRequested(query);
  if (after) {
    query.andWhere('(c.dueDate, c.id) > (:afterDate, :afterId)', {
      afterDate: after.dueDate,
      afterId: after.id,
    });
  }
  return query.orderBy('c.dueDate', 'ASC').addOrderBy('c.id', 'ASC').limit(limit);
}

/**
 * TD64: the cancelled charges whose provider creation never completed and whose last attempt is
 * older than `attemptedBefore`. Served by `IDX_billing_charges_ambiguous_creation (provider_creation_last_attempt_at, id)
 * WHERE status = 'CANCELED' AND provider_creation_status = 'PENDING' AND provider_charge_id IS NULL`:
 * the three predicates are literals so the planner can prove the partial index. A keyset page on
 * `(last attempt, id)`, because a charge the resolver cannot settle yet stays selected.
 */
export function buildAmbiguousCreationQuery(
  repo: Repository<ChargeEntity>,
  attemptedBefore: Date,
  limit: number,
  after?: AmbiguousCreationRef,
): SelectQueryBuilder<ChargeEntity> {
  const query = refQuery(repo)
    .addSelect('c.providerCreationLastAttemptAt', 'lastAttemptAt')
    .where("c.status = 'CANCELED'")
    .andWhere("c.providerCreationStatus = 'PENDING'")
    .andWhere('c.providerChargeId IS NULL')
    .andWhere('c.providerCreationLastAttemptAt < :attemptedBefore', { attemptedBefore });
  excludePurgeRequested(query);
  if (after) query.andWhere(...afterAmbiguousCreation(after));
  return query
    .orderBy('c.providerCreationLastAttemptAt', 'ASC')
    .addOrderBy('c.id', 'ASC')
    .limit(limit);
}
