// @tier standard

import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { ChargeBuilder } from '../../../../test/builders/billing';
import {
  createSweepWorld,
  type SweepTenant,
  type SweepWorld,
} from '../../../../test/utils/billing-sweep-world';
import {
  AMBIGUOUS_CREATION_GRACE_MINUTES,
  PROVIDER_CREATION_LEASE_MINUTES,
} from '../../domain/billing-constants';
import type { Charge } from '../../domain/charge.aggregate';

const MINUTE = 60_000;
const TRUSTED = PROVIDER_CREATION_LEASE_MINUTES + AMBIGUOUS_CREATION_GRACE_MINUTES + 1;

// TD64 against Postgres: a charge cancelled while its provider creation call was in flight, whose
// answer was never stored, is found at the provider by its reference and settled under B-C1.
describe('AmbiguousCreationResolverService (integration)', () => {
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

  const seedAmbiguous = async (minutesAgo: number): Promise<{ charge: Charge; at: Date }> => {
    const at = new Date(Date.now() - minutesAgo * MINUTE);
    const charge = new ChargeBuilder()
      .withTenantId(tenant.tenantId)
      .withSubscriptionId(tenant.subscriptionId)
      .withStatus('CANCELED')
      .withCreationAttempts(1, at)
      .withVersion(undefined)
      .build();
    await world.charges.save(charge);
    return { charge, at };
  };

  const createOrphanAtProvider = async (charge: Charge): Promise<string> => {
    const { providerCustomerId } = await world.provider.ensureCustomer(
      tenant.tenantId,
      {
        name: 'Lava Rápido',
        email: 'billing@example.test',
        taxId: '11144477735',
        taxIdType: 'CPF',
        accountId: 'account-1',
        countryCode: 'BR',
        address: null,
      },
      null,
    );
    // The creation service stores the customer before it calls `createCharge`: the resolver reads it.
    await world.accounts.assignProviderCustomer(tenant.tenantId, 'ASAAS', providerCustomerId);
    const created = await world.provider.createCharge({
      merchantProfileKey: 'BRL_FAKE',
      providerCustomerId,
      dueDate: addDaysUTC(todayUTC(), 7),
      lines: [{ description: 'HOTSITE STANDARD', amountMinor: 4900 }],
      currency: 'BRL',
      taxBehavior: 'INCLUSIVE',
      customerLocation: { countryCode: 'BR' },
      description: 'orphan',
      externalReference: charge.id,
      returnUrl: 'https://app.ikaro.test/dashboard/billing',
    });
    return created.providerChargeId;
  };

  const resolve = (charge: Charge, at: Date) =>
    world.ambiguousResolver.resolve({
      tenantId: tenant.tenantId,
      chargeId: charge.id,
      lastAttemptAt: at,
      correlationId: 'corr-resolver-it',
    });

  const row = async (chargeId: string) =>
    (await world.chargeRows(tenant.tenantId)).find((r) => r.id === chargeId)!;

  it('finds the invoice the provider holds, stores its id and cancels it: nothing stays payable', async () => {
    const { charge, at } = await seedAmbiguous(PROVIDER_CREATION_LEASE_MINUTES + 1);
    const providerChargeId = await createOrphanAtProvider(charge);

    await expect(resolve(charge, at)).resolves.toBe('RESOLVED');

    expect(world.provider.charges.get(providerChargeId)?.state).toBe('CANCELED');
    expect(await row(charge.id)).toMatchObject({
      status: 'CANCELED',
      providerChargeId,
      providerCreationStatus: 'READY',
      providerCancelPending: false,
    });
  });

  it('a provider that never saw the call: the charge becomes FAILED and no provider charge is created', async () => {
    const { charge, at } = await seedAmbiguous(TRUSTED);
    const created = jest.spyOn(world.provider, 'createCharge');

    await expect(resolve(charge, at)).resolves.toBe('ABANDONED');

    expect(created).not.toHaveBeenCalled();
    await expect(world.provider.findChargeByReference(charge.id, 'cus_unused')).resolves.toEqual(
      [],
    );
    expect(await row(charge.id)).toMatchObject({
      status: 'CANCELED',
      providerChargeId: null,
      providerCreationStatus: 'FAILED',
    });
  });

  it('is selected after its lease and leaves the selection once resolved', async () => {
    const { charge, at } = await seedAmbiguous(TRUSTED);
    const cutoff = () => new Date(Date.now() - PROVIDER_CREATION_LEASE_MINUTES * MINUTE);
    const selected = async () =>
      (await world.charges.listAmbiguousCreationForJob(cutoff(), 100_000)).some(
        (ref) => ref.id === charge.id,
      );

    expect(await selected()).toBe(true);
    await resolve(charge, at);
    expect(await selected()).toBe(false);
  });

  it('two runs at once (a redelivered trigger) end consistent: one resolves, one is skipped, one provider cancel', async () => {
    const { charge, at } = await seedAmbiguous(PROVIDER_CREATION_LEASE_MINUTES + 1);
    const providerChargeId = await createOrphanAtProvider(charge);
    const cancel = jest.spyOn(world.provider, 'cancelCharge');
    // Both runs read the charge as ambiguous and look it up before either stores: the interleaving
    // the B-C1 re-check under the lock has to settle, forced so the test does not depend on timing.
    const lookup = world.provider.findChargeByReference.bind(world.provider);
    let arrived = 0;
    let release: () => void = () => undefined;
    const bothLookedUp = new Promise<void>((resolveBoth) => {
      release = resolveBoth;
    });
    jest
      .spyOn(world.provider, 'findChargeByReference')
      .mockImplementation(async (reference, customerId) => {
        const found = await lookup(reference, customerId);
        arrived += 1;
        if (arrived === 2) release();
        await bothLookedUp;
        return found;
      });

    const results = await Promise.all([resolve(charge, at), resolve(charge, at)]);

    expect([...results].sort()).toEqual(['RESOLVED', 'SKIPPED']);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(world.provider.charges.get(providerChargeId)?.state).toBe('CANCELED');
    expect(await row(charge.id)).toMatchObject({
      providerChargeId,
      providerCancelPending: false,
    });
  });

  it('the resolver and a cancel retry on one charge end consistent: stored once, cancelled, flag cleared', async () => {
    const { charge, at } = await seedAmbiguous(PROVIDER_CREATION_LEASE_MINUTES + 1);
    const providerChargeId = await createOrphanAtProvider(charge);
    // The resolver has stored and flagged the charge when its provider cancel starts, so a cancel
    // retry sees the flag. Both are held at the provider until each has arrived, so both act on the
    // flagged row and both then clear the flag under B-C1.
    const cancel = world.provider.cancelCharge.bind(world.provider);
    let arrived = 0;
    let resolverAtCancel: () => void = () => undefined;
    let release: () => void = () => undefined;
    const resolverReached = new Promise<void>((reached) => {
      resolverAtCancel = reached;
    });
    const bothCancelling = new Promise<void>((both) => {
      release = both;
    });
    jest.spyOn(world.provider, 'cancelCharge').mockImplementation(async (id) => {
      arrived += 1;
      if (arrived === 1) resolverAtCancel();
      else release();
      await bothCancelling;
      return cancel(id);
    });

    const resolving = resolve(charge, at);
    await resolverReached;
    const retrying = world.cancellation.execute({
      tenantId: tenant.tenantId,
      chargeIds: [charge.id],
      correlationId: 'corr-cancel-retry',
    });
    const [resolution, retried] = await Promise.all([resolving, retrying]);

    expect(resolution).toBe('RESOLVED');
    expect(retried.leftFlagged).toBe(0);
    expect(world.provider.charges.get(providerChargeId)?.state).toBe('CANCELED');
    expect(await row(charge.id)).toMatchObject({
      status: 'CANCELED',
      providerChargeId,
      providerCreationStatus: 'READY',
      providerCancelPending: false,
    });
  });

  it('another tenant’s ambiguous charge is never touched by this tenant’s run (tenant isolation)', async () => {
    const other = await world.seedSubscription({ configure: (b) => b.withTrialEndsAt(null) });
    const at = new Date(Date.now() - TRUSTED * MINUTE);
    const theirs = new ChargeBuilder()
      .withTenantId(other.tenantId)
      .withSubscriptionId(other.subscriptionId)
      .withStatus('CANCELED')
      .withCreationAttempts(1, at)
      .withVersion(undefined)
      .build();
    await world.charges.save(theirs);

    await expect(
      world.ambiguousResolver.resolve({
        tenantId: tenant.tenantId,
        chargeId: theirs.id,
        lastAttemptAt: at,
        correlationId: 'corr-isolation',
      }),
    ).resolves.toBe('SKIPPED');

    expect((await world.chargeRows(other.tenantId))[0]).toMatchObject({
      providerCreationStatus: 'PENDING',
    });
  });
});
