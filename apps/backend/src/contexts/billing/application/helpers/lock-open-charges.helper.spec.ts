import { ChargeBuilder } from '../../../../test/builders/billing';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { lockOpenCharges } from './lock-open-charges.helper';

const TENANT = '0197b0a0-0000-7000-8000-0000000000a1';
const OTHER_TENANT = '0197b0a0-0000-7000-8000-0000000000b2';

describe('lockOpenCharges (B-C1 after B-R1)', () => {
  let charges: InMemoryChargeRepository;
  const seed = async (build: (b: ChargeBuilder) => ChargeBuilder, tenantId = TENANT) => {
    const charge = build(new ChargeBuilder().withTenantId(tenantId)).build();
    await charges.save(charge);
    return charge;
  };

  beforeEach(() => {
    charges = new InMemoryChargeRepository();
  });

  it('answers nothing and takes no lock when the tenant has no open charge', async () => {
    await seed((b) => b.withStatus('CANCELED'));
    const lock = jest.spyOn(charges, 'findByIdsForUpdate');

    await expect(lockOpenCharges(charges, TENANT)).resolves.toEqual([]);

    expect(lock).not.toHaveBeenCalled();
  });

  it('locks every open charge of the tenant in one batched call, never another tenant’s', async () => {
    const pending = await seed((b) => b.withPeriod('2026-04-01', '2026-04-30'));
    const overdue = await seed((b) =>
      b.withPeriod('2026-05-01', '2026-05-31').withStatus('OVERDUE'),
    );
    await seed((b) => b.withPeriod('2026-03-01', '2026-03-31').withStatus('CANCELED'));
    await seed((b) => b.withPeriod('2026-06-01', '2026-06-30'), OTHER_TENANT);
    const lock = jest.spyOn(charges, 'findByIdsForUpdate');

    const locked = await lockOpenCharges(charges, TENANT);

    expect(lock).toHaveBeenCalledTimes(1);
    expect(lock.mock.calls[0]![0]).toBe(TENANT);
    expect([...lock.mock.calls[0]![1]].sort()).toEqual([pending.id, overdue.id].sort());
    expect(locked.map((c) => c.id).sort()).toEqual([pending.id, overdue.id].sort());
  });

  it('locks only what the predicate keeps', async () => {
    const april = await seed((b) => b.withPeriod('2026-04-01', '2026-04-30'));
    await seed((b) => b.withPeriod('2026-05-01', '2026-05-31'));
    const lock = jest.spyOn(charges, 'findByIdsForUpdate');

    const locked = await lockOpenCharges(charges, TENANT, (c) => c.id === april.id);

    expect(lock.mock.calls[0]![1]).toEqual([april.id]);
    expect(locked.map((c) => c.id)).toEqual([april.id]);
  });

  it('drops a charge a payment settled between the read and the lock', async () => {
    const open = await seed((b) => b.withPeriod('2026-04-01', '2026-04-30'));
    const settled = new ChargeBuilder()
      .withId(open.id)
      .withTenantId(TENANT)
      .withSubscriptionId(open.subscriptionId)
      .withPeriod('2026-04-01', '2026-04-30')
      .withPaid('PIX', new Date('2026-03-10T14:00:00Z'))
      .build();
    jest.spyOn(charges, 'findByIdsForUpdate').mockResolvedValueOnce([settled]);

    await expect(lockOpenCharges(charges, TENANT)).resolves.toEqual([]);
  });
});
