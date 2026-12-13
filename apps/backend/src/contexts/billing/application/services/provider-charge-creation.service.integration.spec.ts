import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import {
  createSweepWorld,
  type SweepTenant,
  type SweepWorld,
} from '../../../../test/utils/billing-sweep-world';

// Two charges of one tenant created at the same moment (a period charge and a recovery charge, or
// two instances of the issue job): both need the tenant's provider customer, and exactly one
// customer may result, stored once on the account, so every webhook resolves to the tenant.
describe('ProviderChargeCreationService (integration): concurrent charges of one tenant', () => {
  let world: SweepWorld;
  let tenant: SweepTenant;

  beforeAll(async () => {
    world = await createSweepWorld();
  });

  beforeEach(async () => {
    tenant = await world.seedSubscription({ configure: (b) => b.withTrialEndsAt(null) });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await world.cleanup();
  });

  afterAll(async () => {
    await world.destroy();
  });

  const seedPending = (offsetDays: number) =>
    world.seedCharge(tenant, {
      dueDate: addDaysUTC(todayUTC(), 7 + offsetDays),
      period: [addDaysUTC(todayUTC(), offsetDays), addDaysUTC(todayUTC(), 30 + offsetDays)],
      ready: false,
    });

  it('creates both at the provider against one customer, stored once on the billing account', async () => {
    const first = await seedPending(0);
    const second = await seedPending(31);

    const results = await Promise.all(
      [first, second].map((charge) =>
        world.creation.execute({
          tenantId: tenant.tenantId,
          chargeId: charge.id,
          correlationId: 'corr-concurrent',
        }),
      ),
    );

    expect(results).toEqual(['READY', 'READY']);
    const account = await world.accounts.findByTenantId(tenant.tenantId);
    expect(account?.providerCustomerId).not.toBeNull();
    const rows = await world.chargeRows(tenant.tenantId);
    expect(rows.map((row) => row.providerCreationStatus)).toEqual(['READY', 'READY']);
    const statuses = await Promise.all(
      rows.map((row) => world.provider.fetchChargeStatus(row.providerChargeId as string)),
    );
    expect(statuses.map((status) => status.state)).toEqual(['PENDING', 'PENDING']);
  });

  it('keeps the customer the account stores: a later charge reuses it instead of creating another', async () => {
    const first = await seedPending(0);
    await world.creation.execute({
      tenantId: tenant.tenantId,
      chargeId: first.id,
      correlationId: 'corr-1',
    });
    const stored = (await world.accounts.findByTenantId(tenant.tenantId))?.providerCustomerId;
    const second = await seedPending(31);
    const ensureCustomer = jest.spyOn(world.provider, 'ensureCustomer');

    const result = await world.creation.execute({
      tenantId: tenant.tenantId,
      chargeId: second.id,
      correlationId: 'corr-2',
    });

    expect(result).toBe('READY');
    // The adapter is handed the stored id, so it updates that customer and never looks one up: the
    // fake's per-tenant memory would hide a call that dropped it, an Asaas lookup race would not.
    expect(ensureCustomer).toHaveBeenCalledWith(tenant.tenantId, expect.anything(), stored);
    expect((await world.accounts.findByTenantId(tenant.tenantId))?.providerCustomerId).toBe(stored);
  });
});
