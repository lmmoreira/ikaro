// @tier critical

import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import {
  AsaasStub,
  customerPayload,
  list,
  ok,
  paymentPayload,
} from '../../infrastructure/providers/asaas-recorded-fixtures';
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

  it('binds one customer when two first calls race: the loser creates no charge and reuses the stored id on its retry', async () => {
    const first = await seedPending(0);
    const second = await seedPending(31);
    // A provider whose first-time `ensureCustomer` is not atomic: both calls reach it before either
    // answers, and each creates its own customer. A call handed a stored id answers with that id.
    const created: string[] = [];
    const handedIds: (string | null)[] = [];
    let arrivals = 0;
    let release: () => void = () => undefined;
    const bothArrived = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Each racer gets its own customer registered in the fake (a distinct memory key per racer), so the
    // fake still accepts a charge against it.
    const registerInFake = world.provider.ensureCustomer.bind(world.provider);
    jest
      .spyOn(world.provider, 'ensureCustomer')
      .mockImplementation(async (tenantId, identity, knownProviderCustomerId) => {
        handedIds.push(knownProviderCustomerId);
        if (knownProviderCustomerId !== null)
          return { providerCustomerId: knownProviderCustomerId };
        arrivals += 1;
        const racer = await registerInFake(`${tenantId}-racer-${arrivals}`, identity, null);
        created.push(racer.providerCustomerId);
        if (arrivals === 2) release();
        await bothArrived;
        return racer;
      });
    const createCharge = jest.spyOn(world.provider, 'createCharge');
    const run = (chargeId: string) =>
      world.creation.execute({ tenantId: tenant.tenantId, chargeId, correlationId: 'corr-race' });

    const results = await Promise.all([run(first.id), run(second.id)]);

    // One call won the binding and went on; the other found the account bound to another customer.
    expect([...results].sort()).toEqual(['PROVIDER_FAILED', 'READY']);
    const bound = (await world.accounts.findByTenantId(tenant.tenantId))?.providerCustomerId;
    expect(created).toContain(bound);
    expect(createCharge).toHaveBeenCalledTimes(1);
    expect(createCharge.mock.calls[0][0].providerCustomerId).toBe(bound);

    const loser = results[0] === 'READY' ? second : first;
    // The loser's creation lease is over by the time the creation retry picks it up again.
    await world.ds.query(
      `UPDATE "billing"."charges" SET "provider_creation_last_attempt_at" = now() - interval '1 hour' WHERE "id" = $1`,
      [loser.id],
    );
    await expect(run(loser.id)).resolves.toBe('READY');

    // The retry was handed the stored id: no third customer, and both charges sit on the bound one.
    expect(handedIds.at(-1)).toBe(bound);
    expect(created).toHaveLength(2);
    expect(createCharge).toHaveBeenCalledTimes(2);
    expect(createCharge.mock.calls.map((call) => call[0].providerCustomerId)).toEqual([
      bound,
      bound,
    ]);
    expect((await world.accounts.findByTenantId(tenant.tenantId))?.providerCustomerId).toBe(bound);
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

// The real adapter over a scripted Asaas, with the duplicates a lost race leaves behind: the oldest
// customer of the reference is the one every racer must settle on, whichever order Asaas lists them.
describe('ProviderChargeCreationService (integration): racers settle on the oldest Asaas customer', () => {
  let world: SweepWorld;
  let tenant: SweepTenant;
  const stub = new AsaasStub();

  beforeAll(async () => {
    world = await createSweepWorld({ appEnv: 'staging', asaas: stub.provider() });
  });

  afterEach(async () => {
    await world.cleanup();
  });

  afterAll(async () => {
    await world.destroy();
  });

  it('binds the oldest customer for both charges and creates no other customer', async () => {
    tenant = await world.seedSubscription({
      configure: (b) => b.withTrialEndsAt(null).withMerchantProfileKey('BRL_ASAAS_SANDBOX'),
    });
    const reference = { externalReference: tenant.tenantId };
    stub
      .on(
        'GET',
        '/customers',
        list([
          customerPayload({ id: 'cus_newer', dateCreated: '2026-11-10', ...reference }),
          customerPayload({ id: 'cus_oldest', dateCreated: '2026-11-09', ...reference }),
        ]),
      )
      // A racer that loads the account after the other bound it takes the stored-id path: it reads
      // that customer by id instead of listing.
      .on('GET', '/customers/cus_oldest', ok(customerPayload({ id: 'cus_oldest', ...reference })))
      .on('PUT', '/customers/cus_oldest', ok(customerPayload({ id: 'cus_oldest', ...reference })))
      .on('PUT', '/customers/cus_newer', ok(customerPayload({ id: 'cus_newer', ...reference })))
      .on(
        'POST',
        '/payments',
        ok(paymentPayload({ id: 'pay_first' })),
        ok(paymentPayload({ id: 'pay_second' })),
      );
    const charges = await Promise.all(
      [0, 31].map((offset) =>
        world.seedCharge(tenant, {
          dueDate: addDaysUTC(todayUTC(), 7 + offset),
          period: [addDaysUTC(todayUTC(), offset), addDaysUTC(todayUTC(), 30 + offset)],
          ready: false,
        }),
      ),
    );

    const results = await Promise.all(
      charges.map((charge) =>
        world.creation.execute({
          tenantId: tenant.tenantId,
          chargeId: charge.id,
          correlationId: 'corr-oldest',
        }),
      ),
    );

    expect(results).toEqual(['READY', 'READY']);
    expect((await world.accounts.findByTenantId(tenant.tenantId))?.providerCustomerId).toBe(
      'cus_oldest',
    );
    expect(stub.callsTo('POST', '/customers')).toHaveLength(0);
    expect(
      stub.callsTo('POST', '/payments').map((call) => (call.body as { customer: string }).customer),
    ).toEqual(['cus_oldest', 'cus_oldest']);
  });

  it('creates no charge and no customer when the stored customer is unknown to Asaas', async () => {
    tenant = await world.seedSubscription({
      configure: (b) => b.withTrialEndsAt(null).withMerchantProfileKey('BRL_ASAAS_SANDBOX'),
    });
    await world.accounts.assignProviderCustomer(tenant.tenantId, 'ASAAS', 'cus_gone');
    const callsBefore = stub.callsTo('POST', '/customers').length;
    stub.on('GET', '/customers/cus_gone', { status: 404 });
    const charge = await world.seedCharge(tenant, {
      dueDate: addDaysUTC(todayUTC(), 7),
      period: [todayUTC(), addDaysUTC(todayUTC(), 30)],
      ready: false,
    });

    const result = await world.creation.execute({
      tenantId: tenant.tenantId,
      chargeId: charge.id,
      correlationId: 'corr-gone',
    });

    expect(result).toBe('PROVIDER_FAILED');
    expect((await world.accounts.findByTenantId(tenant.tenantId))?.providerCustomerId).toBe(
      'cus_gone',
    );
    expect(stub.callsTo('POST', '/customers')).toHaveLength(callsBefore);
    expect((await world.chargeRows(tenant.tenantId))[0].providerCreationStatus).toBe('PENDING');
  });
});

// A purge requested around the provider call. The pre-check refuses a purge already visible; a purge
// committed after it is not fenced (a purge request needs the tenant suspended for at least 24 hours,
// and the PROVIDER step cancels every open charge), so the ordinary READY write is what is pinned.
describe('ProviderChargeCreationService (integration): a purge requested around the provider call', () => {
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

  const seedPending = () =>
    world.seedCharge(tenant, {
      dueDate: addDaysUTC(todayUTC(), 7),
      period: [todayUTC(), addDaysUTC(todayUTC(), 30)],
      ready: false,
    });
  const run = (chargeId: string) =>
    world.creation.execute({ tenantId: tenant.tenantId, chargeId, correlationId: 'corr-purge' });
  // The purge request's shape (docs/LOCK_CATALOG.md B-Q1): the subscription row, locked, marked.
  const requestPurge = () =>
    world.txManager.run(async () => {
      const subscription = await world.subscriptions.findByTenantIdForUpdate(tenant.tenantId);
      if (!subscription) throw new Error('seeded subscription missing');
      subscription.requestPurge(new Date());
      await world.subscriptions.save(subscription);
    });
  const purgeDuringCreateCharge = () => {
    const createCharge = world.provider.createCharge.bind(world.provider);
    return jest.spyOn(world.provider, 'createCharge').mockImplementationOnce(async (input) => {
      const created = await createCharge(input);
      await requestPurge();
      return created;
    });
  };

  it('purge_requested_returns_PURGING_before_the_claim: no provider call and no attempt counted', async () => {
    const charge = await seedPending();
    await requestPurge();
    const createCharge = jest.spyOn(world.provider, 'createCharge');

    await expect(run(charge.id)).resolves.toBe('PURGING');

    expect(createCharge).not.toHaveBeenCalled();
    expect((await world.chargeRows(tenant.tenantId))[0].providerCreationAttempts).toBe(0);
  });

  it('purge_committed_during_the_provider_call_stores_the_link_and_announces_the_charge', async () => {
    const charge = await seedPending();
    purgeDuringCreateCharge();

    await expect(run(charge.id)).resolves.toBe('READY');

    const [row] = await world.chargeRows(tenant.tenantId);
    expect(row.status).toBe('PENDING');
    expect(row.providerCreationStatus).toBe('READY');
    expect(row.providerChargeId).not.toBeNull();
    expect(row.paymentUrl).not.toBeNull();
    expect(row.providerCancelPending).toBe(false);
    expect(
      world.outbox.published.filter(
        (e) => e.eventName === 'ChargeIssued' && e.tenantId === tenant.tenantId,
      ),
    ).toHaveLength(1);
  });
});
