import type { Charge } from '../../domain/charge.aggregate';
import type { IChargeRepository } from '../ports/charge-repository.port';

/**
 * Lock B-C1 on the tenant's open charges, inside the caller's `txManager.run()` and **after** B-R1
 * (docs/LOCK_CATALOG.md): the open charges are read, those `include` keeps are locked in **one**
 * batched, ordered query (never one `findByIdForUpdate` after another), and the ones a payment
 * settled between the read and the lock are dropped, so a caller never tries to cancel a charge
 * that is no longer open. Shared by the manager's cancel and reactivate and the operator's exempt.
 */
export async function lockOpenCharges(
  charges: IChargeRepository,
  tenantId: string,
  include: (charge: Charge) => boolean = () => true,
): Promise<Charge[]> {
  const wanted = (await charges.findOpenByTenant(tenantId)).filter(include);
  if (wanted.length === 0) return [];
  const locked = await charges.findByIdsForUpdate(
    tenantId,
    wanted.map((charge) => charge.id),
  );
  return locked.filter((charge) => charge.open);
}
