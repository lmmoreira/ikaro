import { FindOptionsWhere, In, IsNull, MoreThan, Not } from 'typeorm';
import { ChargeEntity } from '../entities/charge.entity';

const OPEN_STATUSES = ['PENDING', 'OVERDUE'];

/**
 * M27-S11: the tenant's charges the PROVIDER purge step still has to settle (see
 * `IChargeRepository.listPurgeUnresolvedByTenant`): three `OR` branches, each scoped by tenant and
 * after the pass cursor. The ambiguous branch is the TD64 predicate of
 * `IDX_billing_charges_ambiguous_creation` plus a recorded attempt, so a charge cancelled before any
 * provider call is not selected.
 */
export function purgeUnresolvedWhere(
  tenantId: string,
  afterId: string | null,
): FindOptionsWhere<ChargeEntity>[] {
  const cursor = afterId === null ? {} : { id: MoreThan(afterId) };
  return [
    { tenantId, status: In(OPEN_STATUSES), ...cursor },
    { tenantId, status: 'CANCELED', providerCancelPending: true, ...cursor },
    {
      tenantId,
      status: 'CANCELED',
      providerCreationStatus: 'PENDING',
      providerChargeId: IsNull(),
      providerCreationLastAttemptAt: Not(IsNull()),
      ...cursor,
    },
  ];
}
