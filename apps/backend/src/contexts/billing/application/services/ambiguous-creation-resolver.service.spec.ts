import { AppLogger } from '../../../../shared/observability/app-logger';
import {
  ChargeBuilder,
  ProviderCustomerIdentityBuilder,
  SubscriptionBuilder,
} from '../../../../test/builders/billing';
import {
  createSweepHarness,
  SWEEP_NOW,
} from '../../../../test/infrastructure/billing-sweep-harness';
import type { Charge } from '../../domain/charge.aggregate';
import {
  AMBIGUOUS_CREATION_GRACE_MINUTES,
  AMBIGUOUS_CREATION_WAIT_CAP_HOURS,
  PROVIDER_CREATION_LEASE_MINUTES,
} from '../../domain/billing-constants';
import { ChargeAlreadyPaidError } from '../../domain/errors/billing-provider.errors';
import type { FakeCharge } from '../../infrastructure/providers/fake-billing.types';

const MINUTE = 60_000;
const CORRELATION_ID = 'corr-resolver';

describe('AmbiguousCreationResolverService', () => {
  let h: ReturnType<typeof createSweepHarness>;
  let tenantId: string;
  let subscriptionId: string;

  beforeEach(async () => {
    h = createSweepHarness();
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    tenantId = subscription.tenantId;
    subscriptionId = subscription.id;
    await h.seedTenant(subscription);
  });

  afterEach(() => jest.restoreAllMocks());

  // A charge cancelled while its creation call was in flight: `CANCELED`, creation still `PENDING`,
  // no provider id, one attempt recorded `minutesAgo` minutes before the harness clock.
  const seedAmbiguous = async (
    minutesAgo: number,
    configure: (b: ChargeBuilder) => ChargeBuilder = (b) => b,
  ): Promise<Charge> => {
    const charge = configure(
      new ChargeBuilder()
        .withTenantId(tenantId)
        .withSubscriptionId(subscriptionId)
        .withStatus('CANCELED')
        .withCreationAttempts(1, new Date(SWEEP_NOW.getTime() - minutesAgo * MINUTE)),
    ).build();
    await h.charges.save(charge);
    return charge;
  };

  // The provider customer the creation service stores before it calls `createCharge`: the resolver reads it.
  const storeProviderCustomer = async (): Promise<string> => {
    const { providerCustomerId } = await h.provider.ensureCustomer(
      tenantId,
      new ProviderCustomerIdentityBuilder().withTaxId('11144477735', 'CPF').build(),
      null,
    );
    await h.accounts.assignProviderCustomer(tenantId, 'ASAAS', providerCustomerId);
    return providerCustomerId;
  };

  // What the provider holds after the call that never answered: a payable charge for our id.
  const createAtProvider = async (charge: Charge): Promise<string> => {
    const providerCustomerId = await storeProviderCustomer();
    const created = await h.provider.createCharge({
      merchantProfileKey: 'BRL_FAKE',
      providerCustomerId,
      dueDate: '2026-03-17',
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

  const resolve = (charge: Charge, minutesAgo: number) =>
    h.ambiguousResolver.resolve({
      tenantId,
      chargeId: charge.id,
      lastAttemptAt: new Date(SWEEP_NOW.getTime() - minutesAgo * MINUTE),
      correlationId: CORRELATION_ID,
    });

  const stored = async (charge: Charge): Promise<Charge> => {
    const found = await h.charges.findById(tenantId, charge.id);
    if (found === null) throw new Error('the charge disappeared');
    return found;
  };

  const AFTER_LEASE = PROVIDER_CREATION_LEASE_MINUTES + 1;

  it('finds the invoice, stores it, flags it and cancels it at the provider', async () => {
    const charge = await seedAmbiguous(AFTER_LEASE);
    const providerChargeId = await createAtProvider(charge);

    await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('RESOLVED');

    const after = await stored(charge);
    expect(after.providerChargeId).toBe(providerChargeId);
    expect(after.providerCreationStatus).toBe('READY');
    expect(after.providerCancelPending).toBe(false);
    expect(after.status).toBe('CANCELED');
    expect((await h.provider.fetchChargeStatus(providerChargeId)).state).toBe('CANCELED');
  });

  it('raises no event and stores no payment link for the cancelled charge', async () => {
    const charge = await seedAmbiguous(AFTER_LEASE);
    await createAtProvider(charge);
    h.outbox.published.length = 0;

    await resolve(charge, AFTER_LEASE);

    expect(h.outbox.published).toEqual([]);
    expect((await stored(charge)).paymentUrl).toBeNull();
  });

  it('leaves the flag set for the cancel retry when the provider cancel fails', async () => {
    const charge = await seedAmbiguous(AFTER_LEASE);
    const providerChargeId = await createAtProvider(charge);
    jest.spyOn(h.provider, 'cancelCharge').mockRejectedValueOnce(new Error('provider down'));

    await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('RESOLVED');

    const after = await stored(charge);
    expect(after.providerChargeId).toBe(providerChargeId);
    expect(after.providerCancelPending).toBe(true);
  });

  describe('more than one provider charge for the reference', () => {
    const addDuplicate = (charge: Charge, state: FakeCharge['state'] = 'PENDING'): string => {
      const id = `pay_fake_duplicate_${state}`;
      h.provider.charges.set(id, {
        id,
        paymentId: id,
        customerId: 'cus_unused',
        externalReference: charge.id,
        amountMinor: 4900,
        dueDate: '2026-03-17',
        paymentUrl: `https://fake-billing.invalid/i/${id}`,
        state,
        paymentMethod: state === 'PAID' ? 'PIX' : null,
        paidAt: state === 'PAID' ? SWEEP_NOW : null,
        disputeOpen: false,
        refundedMinor: 0,
      });
      return id;
    };

    it('cancels every payable match and warns', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      const first = await createAtProvider(charge);
      const duplicate = addDuplicate(charge);
      const warn = jest.spyOn(AppLogger.prototype, 'warn');

      await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('RESOLVED');

      expect((await h.provider.fetchChargeStatus(first)).state).toBe('CANCELED');
      expect((await h.provider.fetchChargeStatus(duplicate)).state).toBe('CANCELED');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('billing_ambiguous_creation_duplicates'),
        expect.objectContaining({ chargeId: charge.id, matches: 2 }),
      );
    });

    it('stores the paid match and cancels the payable one: the payment webhook finds the charge by that id', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      const payable = await createAtProvider(charge);
      const paid = addDuplicate(charge, 'PAID');
      const cancel = jest.spyOn(h.provider, 'cancelCharge');

      await resolve(charge, AFTER_LEASE);

      expect(cancel).not.toHaveBeenCalledWith(paid);
      expect((await h.provider.fetchChargeStatus(paid)).state).toBe('PAID');
      expect((await h.provider.fetchChargeStatus(payable)).state).toBe('CANCELED');
      const after = await stored(charge);
      expect(after.providerChargeId).toBe(paid);
      expect(after.providerCancelPending).toBe(false);
    });

    it('leaves the charge ambiguous when a duplicate cannot be cancelled, so the next run starts again', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      await createAtProvider(charge);
      addDuplicate(charge);
      jest.spyOn(h.provider, 'cancelCharge').mockRejectedValue(new Error('provider down'));

      await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('LEFT');

      const after = await stored(charge);
      expect(after.providerChargeId).toBeNull();
      expect(after.providerCreationStatus).toBe('PENDING');
    });

    it('a duplicate that turns out to be paid while it is cancelled becomes the stored invoice, and the other one is cancelled', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      const first = await createAtProvider(charge);
      const duplicate = addDuplicate(charge);
      jest
        .spyOn(h.provider, 'cancelCharge')
        .mockRejectedValueOnce(new ChargeAlreadyPaidError(duplicate));

      await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('RESOLVED');

      expect((await h.provider.fetchChargeStatus(first)).state).toBe('CANCELED');
      const after = await stored(charge);
      expect(after.providerChargeId).toBe(duplicate);
      expect(after.providerCancelPending).toBe(false);
    });
  });

  it('stores a paid invoice without cancelling it: the webhook settles the payment', async () => {
    const charge = await seedAmbiguous(AFTER_LEASE);
    const providerChargeId = await createAtProvider(charge);
    h.provider.simulatePayment(providerChargeId, 'PIX');
    const cancel = jest.spyOn(h.provider, 'cancelCharge');

    await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('RESOLVED');

    expect(cancel).not.toHaveBeenCalled();
    const after = await stored(charge);
    expect(after.providerChargeId).toBe(providerChargeId);
    expect(after.providerCancelPending).toBe(false);
  });

  it('ignores a provider charge whose reference is not exactly the charge id', async () => {
    const charge = await seedAmbiguous(AFTER_LEASE + AMBIGUOUS_CREATION_GRACE_MINUTES);
    jest.spyOn(h.provider, 'findChargeByReference').mockResolvedValue([
      {
        providerChargeId: 'pay_other',
        state: 'PENDING',
        paymentMethod: null,
        paidAt: null,
        receiptUrl: null,
        amountMinor: 4900,
        disputeOpen: false,
        externalReference: `${charge.id}-suffix`,
      },
    ]);
    const cancel = jest.spyOn(h.provider, 'cancelCharge');

    await expect(resolve(charge, AFTER_LEASE + AMBIGUOUS_CREATION_GRACE_MINUTES)).resolves.toBe(
      'ABANDONED',
    );

    expect(cancel).not.toHaveBeenCalled();
  });

  describe('the provider customer', () => {
    it("looks the charge up with the account's stored provider customer id", async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      await createAtProvider(charge);
      const customerId = (await h.accounts.findByTenantId(tenantId))?.providerCustomerId;
      const lookup = jest.spyOn(h.provider, 'findChargeByReference');

      await resolve(charge, AFTER_LEASE);

      expect(customerId).toEqual(expect.any(String));
      expect(lookup).toHaveBeenCalledWith(charge.id, customerId);
    });

    it('makes no lookup when the account stores no provider customer: createCharge never ran', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      const lookup = jest.spyOn(h.provider, 'findChargeByReference');

      await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('WAITING');

      expect(lookup).not.toHaveBeenCalled();
      expect((await stored(charge)).providerCreationStatus).toBe('PENDING');
    });

    it('abandons the charge once the attempt is old enough, with no lookup either', async () => {
      const trusted = PROVIDER_CREATION_LEASE_MINUTES + AMBIGUOUS_CREATION_GRACE_MINUTES;
      const charge = await seedAmbiguous(trusted);
      const lookup = jest.spyOn(h.provider, 'findChargeByReference');

      await expect(resolve(charge, trusted)).resolves.toBe('ABANDONED');

      expect(lookup).not.toHaveBeenCalled();
      expect((await stored(charge)).providerCreationStatus).toBe('FAILED');
    });
  });

  describe('nothing at the provider', () => {
    const TRUSTED = PROVIDER_CREATION_LEASE_MINUTES + AMBIGUOUS_CREATION_GRACE_MINUTES;

    // `createCharge` was called (the customer is stored) but the provider holds no invoice for us.
    beforeEach(async () => {
      await storeProviderCustomer();
    });

    it('marks the charge FAILED once the attempt is older than the lease plus the grace margin', async () => {
      const charge = await seedAmbiguous(TRUSTED);

      await expect(resolve(charge, TRUSTED)).resolves.toBe('ABANDONED');

      const after = await stored(charge);
      expect(after.providerCreationStatus).toBe('FAILED');
      expect(after.providerChargeId).toBeNull();
      expect(after.status).toBe('CANCELED');
    });

    it('waits while the attempt is younger than that, so a lagging provider list is not trusted', async () => {
      const charge = await seedAmbiguous(TRUSTED - 1);

      await expect(resolve(charge, TRUSTED - 1)).resolves.toBe('WAITING');

      expect((await stored(charge)).providerCreationStatus).toBe('PENDING');
    });

    it('judges the age at the moment the lookup started, not when its answer came back', async () => {
      const charge = await seedAmbiguous(TRUSTED - 1);
      const lookup = h.provider.findChargeByReference.bind(h.provider);
      jest
        .spyOn(h.provider, 'findChargeByReference')
        .mockImplementation(async (reference, customerId) => {
          const found = await lookup(reference, customerId);
          h.clock.advanceMs(2 * MINUTE);
          return found;
        });

      await expect(resolve(charge, TRUSTED - 1)).resolves.toBe('WAITING');

      expect((await stored(charge)).providerCreationStatus).toBe('PENDING');
    });
  });

  describe('a provider failure', () => {
    it('leaves the charge untouched for the next run when the lookup fails', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      await createAtProvider(charge);
      h.provider.failNextCall('UNAVAILABLE');

      await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('LEFT');

      const after = await stored(charge);
      expect(after.providerChargeId).toBeNull();
      expect(after.providerCreationStatus).toBe('PENDING');
    });

    it('logs billing_ambiguous_creation_unresolved at error once the wait cap has passed', async () => {
      const pastCap = AMBIGUOUS_CREATION_WAIT_CAP_HOURS * 60 + 1;
      const charge = await seedAmbiguous(pastCap);
      await createAtProvider(charge);
      h.provider.failNextCall('UNAVAILABLE');
      const error = jest.spyOn(AppLogger.prototype, 'error');

      await expect(resolve(charge, pastCap)).resolves.toBe('LEFT');

      expect(error).toHaveBeenCalledWith(
        'billing_ambiguous_creation_unresolved',
        expect.anything(),
        expect.objectContaining({ tenantId, chargeId: charge.id }),
      );
    });

    it('only warns before the wait cap', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE);
      await createAtProvider(charge);
      h.provider.failNextCall('UNAVAILABLE');
      const error = jest.spyOn(AppLogger.prototype, 'error');

      await resolve(charge, AFTER_LEASE);

      expect(error).not.toHaveBeenCalled();
    });
  });

  describe('a charge that is not ambiguous is left alone', () => {
    const expectUntouched = async (charge: Charge) => {
      const lookup = jest.spyOn(h.provider, 'findChargeByReference');
      await expect(resolve(charge, AFTER_LEASE)).resolves.toBe('SKIPPED');
      expect(lookup).not.toHaveBeenCalled();
    };

    it('a cancelled charge that has a provider id', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE, (b) =>
        b.withProviderReady('ASAAS', 'pay_known'),
      );
      await expectUntouched(charge);
    });

    it('an open charge', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE, (b) => b.withStatus('PENDING'));
      await expectUntouched(charge);
    });

    it('a charge already marked FAILED', async () => {
      const charge = await seedAmbiguous(AFTER_LEASE, (b) =>
        b.withProviderCreationStatus('FAILED'),
      );
      await expectUntouched(charge);
    });

    it("another tenant's ambiguous charge, asked for under this tenant's id (tenant isolation)", async () => {
      const otherSubscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await h.seedTenant(otherSubscription);
      const others = new ChargeBuilder()
        .withTenantId(otherSubscription.tenantId)
        .withSubscriptionId(otherSubscription.id)
        .withStatus('CANCELED')
        .withCreationAttempts(1, new Date(SWEEP_NOW.getTime() - AFTER_LEASE * MINUTE))
        .build();
      await h.charges.save(others);

      await expectUntouched(others);

      const after = await h.charges.findById(otherSubscription.tenantId, others.id);
      expect(after?.providerCreationStatus).toBe('PENDING');
    });

    it('a charge that does not exist for this tenant', async () => {
      const other = new ChargeBuilder().withStatus('CANCELED').build();
      await expectUntouched(other);
    });
  });

  it('skips a charge whose merchant profile no adapter serves yet', async () => {
    const sandbox = new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withMerchantProfileKey('BRL_ASAAS_SANDBOX')
      .build();
    await h.seedTenant(sandbox);
    const charge = new ChargeBuilder()
      .withTenantId(sandbox.tenantId)
      .withSubscriptionId(sandbox.id)
      .withMerchantProfileKey('BRL_ASAAS_SANDBOX')
      .withStatus('CANCELED')
      .withCreationAttempts(1, new Date(SWEEP_NOW.getTime() - AFTER_LEASE * MINUTE))
      .build();
    await h.charges.save(charge);
    const lookup = jest.spyOn(h.provider, 'findChargeByReference');

    await expect(
      h.ambiguousResolver.resolve({
        tenantId: sandbox.tenantId,
        chargeId: charge.id,
        lastAttemptAt: new Date(SWEEP_NOW.getTime() - AFTER_LEASE * MINUTE),
        correlationId: CORRELATION_ID,
      }),
    ).resolves.toBe('SKIPPED');

    expect(lookup).not.toHaveBeenCalled();
  });
});
