import { localDateEndUTC } from '../../../../shared/utils/calendar-date';
import {
  BillingAccountBuilder,
  ChargeBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
  TenantPurgeJobBuilder,
} from '../../../../test/builders/billing';
import { AddressBuilder } from '../../../../test/builders/shared';
import { createCancelHarness } from '../../../../test/infrastructure/billing-cancel-harness';
import { PROVIDER_CREATION_LEASE_MINUTES } from '../../domain/billing-constants';
import {
  BillingAddressRequiredError,
  BillingProviderUnavailableError,
  BillingTenantNotFoundError,
} from '../../domain/errors/billing-domain.error';
import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import { ReactivateNotAllowedError } from '../../domain/errors/subscription-lifecycle.errors';
import type { Subscription } from '../../domain/subscription.aggregate';

const ZONE = 'America/Sao_Paulo';
const SUSPENDED_AT = new Date('2026-03-01T15:00:00Z');
const MARCH_END = localDateEndUTC('2026-03-31', ZONE);
const CORRELATION = 'corr-reactivate';

// One open-ended HOTSITE item (R$ 49,00 in the harness), started before any date a spec uses.
const hotsite = () =>
  new SubscriptionItemBuilder()
    .withFeatureKey('HOTSITE')
    .withStartsAt(new Date('2026-01-01T03:00:00Z'))
    .build();

const suspended = (reason: 'NON_PAYMENT' | 'CANCELED' | 'PAYMENT_REVERSED' | 'OPERATOR') =>
  new SubscriptionBuilder()
    .withTrialEndsAt(null)
    .withItems([hotsite()])
    .withSuspension(reason, SUSPENDED_AT)
    .build();

const scheduledCancel = () =>
  new SubscriptionBuilder()
    .withStatus('ACTIVE')
    .withItems([hotsite()])
    .withAnchorDay(1)
    .withTrialEndsAt(null)
    .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), MARCH_END)
    .withCancelAt(MARCH_END)
    .withNextDueDate('2026-05-01')
    .build();

describe('ReactivateSubscriptionUseCase (UC-134)', () => {
  let h: ReturnType<typeof createCancelHarness>;

  const reactivate = (subscription: Subscription) =>
    h.reactivate.execute({ tenantId: subscription.tenantId, correlationId: CORRELATION });
  const published = () => h.outbox.published.map((envelope) => envelope.eventName);
  const stored = async (subscription: Subscription) =>
    (await h.subscriptions.findByTenantId(subscription.tenantId))!;
  const charge = async (subscription: Subscription, id: string) =>
    (await h.charges.findById(subscription.tenantId, id))!;
  const openRecovery = (subscription: Subscription) =>
    h.charges.findOpenRecoveryBySubscription(subscription.tenantId, subscription.id);

  beforeEach(() => {
    h = createCancelHarness();
  });

  describe('a payment suspension: one month of the selected plan, paid to reactivate', () => {
    it.each(['NON_PAYMENT', 'PAYMENT_REVERSED'] as const)(
      '%s cancels the stale open charge and issues one payable RECOVERY charge, never a URL',
      async (reason) => {
        const subscription = suspended(reason);
        await h.seedTenant(subscription);
        const stale = await h.seedCharge(subscription, {
          period: ['2026-03-01', '2026-03-31'],
          dueDate: '2026-03-01',
          status: 'OVERDUE',
        });

        const result = await reactivate(subscription);

        expect(result.cancelAt).toBeNull();
        expect(result.openCharge).toMatchObject({
          kind: 'RECOVERY',
          status: 'PENDING',
          amountMinor: 4900,
          hasPaymentLink: true,
        });
        expect(JSON.stringify(result)).not.toContain('https://');
        const old = await charge(subscription, stale.id);
        expect([old.status, old.providerCancelPending]).toEqual(['CANCELED', false]);
        const recovery = (await openRecovery(subscription))!;
        expect(recovery.id).toBe(result.openCharge!.id);
        expect(recovery.periodStart).toBeNull();
        expect(published()).toContain('ChargeIssued');
        expect((await stored(subscription)).status).toBe('SUSPENDED');
      },
    );

    it('CANCELED has no open charge: the recovery charge is priced from the plan the manager saved while suspended', async () => {
      const subscription = suspended('CANCELED');
      await h.seedTenant(subscription);
      await h.savePlan.execute({
        tenantId: subscription.tenantId,
        items: [
          { featureKey: 'HOTSITE', tier: 'STANDARD' },
          { featureKey: 'BOOKING', tier: 'STANDARD' },
        ],
        actorId: 'manager-1',
        correlationId: CORRELATION,
      });

      const result = await reactivate(subscription);

      expect(result.openCharge).toMatchObject({ kind: 'RECOVERY', amountMinor: 4900 + 3900 });
    });

    it('is idempotent: a second call returns the same open charge and never a second recovery charge', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);

      const first = await reactivate(subscription);
      const second = await reactivate(subscription);

      expect(second.openCharge?.id).toBe(first.openCharge?.id);
      const recoveries = (await h.charges.findOpenByTenant(subscription.tenantId)).filter(
        (c) => c.kind === 'RECOVERY',
      );
      expect(recoveries).toHaveLength(1);
    });

    it('treats an old charge the provider says was just paid as the payment: reactivated, no recovery charge left (A4)', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      const stale = await h.seedCharge(subscription, {
        period: ['2026-03-01', '2026-03-31'],
        dueDate: '2026-03-01',
        status: 'OVERDUE',
      });
      h.provider.simulatePayment(stale.providerChargeId!, 'PIX');

      const result = await reactivate(subscription);

      expect(result).toEqual({ cancelAt: null, openCharge: null });
      expect((await charge(subscription, stale.id)).status).toBe('PAID');
      expect(await openRecovery(subscription)).toBeNull();
      expect((await stored(subscription)).status).toBe('ACTIVE');
    });

    it('a provider that cannot create the charge → BILLING_PROVIDER_UNAVAILABLE, the charge stays PENDING for the retry (A3)', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      h.provider.failNextCall('UNAVAILABLE');

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(
        BillingProviderUnavailableError,
      );

      const pending = (await openRecovery(subscription))!;
      expect([pending.status, pending.providerCreationStatus]).toEqual(['PENDING', 'PENDING']);
      // Inside the creation lease of the failed attempt a retry returns that same charge, with no
      // link yet (`payment-link` then answers a retryable 503); it never issues a second charge.
      const inside = await reactivate(subscription);
      expect(inside.openCharge).toMatchObject({ id: pending.id, hasPaymentLink: false });
      // Once the lease is over, the manager's retry makes it payable.
      h.clock.advanceMs((PROVIDER_CREATION_LEASE_MINUTES + 1) * 60_000);
      const retried = await reactivate(subscription);
      expect(retried.openCharge).toMatchObject({ id: pending.id, hasPaymentLink: true });
    });

    it('an incomplete billing identity refuses the request and creates and cancels nothing (A6)', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription, { billable: false });
      const stale = await h.seedCharge(subscription, {
        period: ['2026-03-01', '2026-03-31'],
        dueDate: '2026-03-01',
        status: 'OVERDUE',
      });

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(BillingAddressRequiredError);

      expect((await charge(subscription, stale.id)).status).toBe('OVERDUE');
      expect(await openRecovery(subscription)).toBeNull();
      expect(published()).toEqual([]);
    });

    it('a US account with an address but no billing email is refused the same way and nothing is created (M28-S02)', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      h.accounts.saved.length = 0;
      await h.accounts.save(
        new BillingAccountBuilder()
          .withTenantId(subscription.tenantId)
          .asBillableUnitedStates()
          .build(),
      );

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(BillingAddressRequiredError);

      expect(await openRecovery(subscription)).toBeNull();
      expect(published()).toEqual([]);
    });

    it('a recovery charge the sweep held for a missing address: still refused without the address, returned and made payable once it is saved', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription, { billable: false });
      const held = await h.seedCharge(subscription, {
        kind: 'RECOVERY',
        dueDate: '2026-03-15',
        ready: false,
      });

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(BillingAddressRequiredError);
      expect((await charge(subscription, held.id)).providerCreationStatus).toBe('PENDING');

      // The manager saves the billing address.
      h.accounts.saved.length = 0;
      await h.accounts.save(
        new BillingAccountBuilder()
          .withTenantId(subscription.tenantId)
          .withTaxId('11144477735', 'CPF')
          .withAddress(new AddressBuilder().build())
          .build(),
      );
      const result = await reactivate(subscription);

      expect(result.openCharge).toMatchObject({ id: held.id, hasPaymentLink: true });
      expect(
        (await h.charges.findOpenByTenant(subscription.tenantId)).filter(
          (c) => c.kind === 'RECOVERY',
        ),
      ).toHaveLength(1);
    });
  });

  describe('a scheduled cancel inside the paid period', () => {
    it('clears cancelAt, raises no event and, outside the issue lead, leaves the cancelled period to the issue job with the due date moved back', async () => {
      const subscription = scheduledCancel();
      await h.seedTenant(subscription);

      const result = await reactivate(subscription);

      expect(result).toEqual({ cancelAt: null, openCharge: null });
      const now = await stored(subscription);
      expect(now.cancelAt).toBeNull();
      expect(now.nextDueDate?.value).toBe('2026-04-01');
      expect(published()).toEqual([]);
      expect(await h.charges.findOpenByTenant(subscription.tenantId)).toEqual([]);
    });

    it('inside the issue lead the cancelled period is invoiced again at once, once, with its own period dates and no due-date advance beyond it', async () => {
      h.clock.setTo(new Date('2026-03-25T15:00:00Z'));
      const subscription = scheduledCancel();
      await h.seedTenant(subscription);
      const cancelled = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-04-01', '2026-04-30')
        .withDueDate('2026-04-01')
        .withStatus('CANCELED')
        .build();
      await h.charges.save(cancelled);

      const result = await reactivate(subscription);

      expect(result.openCharge).toBeNull();
      const open = await h.charges.findOpenByTenant(subscription.tenantId);
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({ kind: 'PERIOD' });
      expect(open[0]!.periodStart?.value).toBe('2026-04-01');
      expect(open[0]!.periodEnd?.value).toBe('2026-04-30');
      expect(open[0]!.providerCreationStatus).toBe('READY');
      expect((await stored(subscription)).nextDueDate?.value).toBe('2026-05-01');
      // A second reactivate has nothing to undo any more.
      await expect(reactivate(subscription)).rejects.toBeInstanceOf(ReactivateNotAllowedError);
    });

    it('leaves the due date alone when a live charge already holds the cancelled period (it would collide on the period index)', async () => {
      const subscription = scheduledCancel();
      await h.seedTenant(subscription);
      const paidLate = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-04-01', '2026-04-30')
        .withDueDate('2026-04-01')
        .withPaid('PIX', new Date('2026-03-09T12:00:00Z'))
        .build();
      await h.charges.save(paidLate);

      await reactivate(subscription);

      const now = await stored(subscription);
      expect([now.cancelAt, now.nextDueDate?.value]).toEqual([null, '2026-05-01']);
    });

    it('with no billing address the period is held, not failed: the cancel is undone and the issue job finishes it later', async () => {
      h.clock.setTo(new Date('2026-03-25T15:00:00Z'));
      const subscription = scheduledCancel();
      await h.seedTenant(subscription, { billable: false });

      const result = await reactivate(subscription);

      expect(result).toEqual({ cancelAt: null, openCharge: null });
      expect((await stored(subscription)).cancelAt).toBeNull();
      expect(await h.charges.findOpenByTenant(subscription.tenantId)).toEqual([]);
    });
  });

  describe('a scheduled cancel whose date has passed, before the sweep suspends it', () => {
    it('is refused with CANCELLATION_DUE and changes nothing: no cancel undone, no due date moved, no charge', async () => {
      h.clock.setTo(new Date('2026-04-01T03:00:00Z'));
      const subscription = scheduledCancel();
      await h.seedTenant(subscription);

      const refusal = await reactivate(subscription).catch((err: unknown) => err);
      expect(refusal).toBeInstanceOf(ReactivateNotAllowedError);
      expect(refusal).toMatchObject({ reason: 'CANCELLATION_DUE' });

      const now = await stored(subscription);
      expect([now.cancelAt, now.nextDueDate?.value]).toEqual([MARCH_END, '2026-05-01']);
      expect(published()).toEqual([]);
      expect(await h.charges.findOpenByTenant(subscription.tenantId)).toEqual([]);
    });
  });

  describe('the charge lock (B-C1) after the subscription lock', () => {
    it('locks every open charge in one batched, tenant-scoped call and cancels all of them', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      const february = await h.seedCharge(subscription, {
        period: ['2026-02-01', '2026-02-28'],
        dueDate: '2026-02-01',
        status: 'OVERDUE',
      });
      const march = await h.seedCharge(subscription, {
        period: ['2026-03-01', '2026-03-31'],
        dueDate: '2026-03-01',
        status: 'OVERDUE',
      });
      const lock = jest.spyOn(h.charges, 'findByIdsForUpdate');

      await reactivate(subscription);

      expect(lock).toHaveBeenCalledTimes(1);
      expect(lock.mock.calls[0]![0]).toBe(subscription.tenantId);
      expect([...lock.mock.calls[0]![1]].sort()).toEqual([february.id, march.id].sort());
      expect((await charge(subscription, february.id)).status).toBe('CANCELED');
      expect((await charge(subscription, march.id)).status).toBe('CANCELED');
    });

    it('a charge that became PAID between the read and the lock is left alone and does not fail the reactivate', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      const stale = await h.seedCharge(subscription, {
        period: ['2026-03-01', '2026-03-31'],
        dueDate: '2026-03-01',
        status: 'OVERDUE',
      });
      const settled = new ChargeBuilder()
        .withId(stale.id)
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-03-01', '2026-03-31')
        .withDueDate('2026-03-01')
        .withPaid('PIX', new Date('2026-03-10T14:00:00Z'))
        .build();
      jest.spyOn(h.charges, 'findByIdsForUpdate').mockResolvedValueOnce([settled]);

      await expect(reactivate(subscription)).resolves.toMatchObject({
        openCharge: { kind: 'RECOVERY' },
      });

      expect(settled.status).toBe('PAID');
    });
  });

  describe('what the provider step answered', () => {
    const answer = (creation: string, paid = false) =>
      jest.spyOn(h.reissue, 'execute').mockResolvedValueOnce({ paid, creation: creation as never });

    // What happens between the commit and the provider call: the charge the use case inserted is
    // closed by someone else, and the provider step then answers about the closed charge.
    const closedMeanwhile = async (subscription: Subscription, replace: boolean) => {
      const original = (await openRecovery(subscription))!;
      original.cancelLocally();
      await h.charges.save(original);
      if (!replace) return { original, replacement: null };
      const replacement = await h.recoveryPlanner.planReplacing(subscription, h.clock.now());
      await h.charges.save(replacement);
      return { original, replacement };
    };

    it('CANCELED: a plan save re-issued the charge meanwhile: the answer is the replacement, not an error', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      let replacementId: string | null = null;
      jest.spyOn(h.reissue, 'execute').mockImplementationOnce(async () => {
        replacementId = (await closedMeanwhile(subscription, true)).replacement!.id;
        return { paid: false, creation: 'CANCELED' };
      });

      const result = await reactivate(subscription);

      expect(result.openCharge?.id).toBe(replacementId);
    });

    it('EXEMPT: the tenant was exempted meanwhile and the charge closed: no charge is handed over, no error', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      jest.spyOn(h.reissue, 'execute').mockImplementationOnce(async () => {
        await closedMeanwhile(subscription, false);
        return { paid: false, creation: 'EXEMPT' };
      });

      await expect(reactivate(subscription)).resolves.toEqual({ cancelAt: null, openCharge: null });
    });

    it('HELD: the billing identity went missing meanwhile → BILLING_ADDRESS_REQUIRED', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      answer('HELD');

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(BillingAddressRequiredError);
    });

    it.each(['PROVIDER_FAILED', 'PROVIDER_UNSUPPORTED'])(
      '%s → a retryable BILLING_PROVIDER_UNAVAILABLE, the charge stays for the retry',
      async (creation) => {
        const subscription = suspended('NON_PAYMENT');
        await h.seedTenant(subscription);
        answer(creation);

        await expect(reactivate(subscription)).rejects.toBeInstanceOf(
          BillingProviderUnavailableError,
        );

        expect(await openRecovery(subscription)).not.toBeNull();
      },
    );
  });

  describe('refusals: nothing changes', () => {
    it('an OPERATOR suspension is never lifted by the manager, whatever the address or an open charge', async () => {
      const subscription = suspended('OPERATOR');
      await h.seedTenant(subscription);

      await expect(reactivate(subscription)).rejects.toMatchObject({
        reason: 'OPERATOR_SUSPENSION',
      });

      expect((await stored(subscription)).suspensionReason).toBe('OPERATOR');
      expect(await openRecovery(subscription)).toBeNull();
      expect(published()).toEqual([]);
    });

    it.each([
      [
        'an active subscription with nothing scheduled',
        () => new SubscriptionBuilder().withStatus('ACTIVE'),
      ],
      ['an exempt subscription', () => new SubscriptionBuilder().withExempt(true)],
    ])('%s has nothing to reactivate', async (_label, build) => {
      const subscription = build().build();
      await h.seedTenant(subscription);

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(ReactivateNotAllowedError);

      expect(published()).toEqual([]);
    });
  });

  it("only ever touches the caller's tenant", async () => {
    const mine = suspended('NON_PAYMENT');
    const theirs = suspended('NON_PAYMENT');
    await h.seedTenant(mine);
    await h.seedTenant(theirs);

    await reactivate(mine);

    expect(await openRecovery(theirs)).toBeNull();
    expect(await openRecovery(mine)).not.toBeNull();
  });

  it('answers not found for a tenant with no subscription', async () => {
    await expect(
      h.reactivate.execute({
        tenantId: '0197b0a0-0000-7000-8000-0000000000ff',
        correlationId: CORRELATION,
      }),
    ).rejects.toBeInstanceOf(BillingTenantNotFoundError);
  });

  describe('a tenant with a purge requested (M27-S03, UC-134 A1)', () => {
    const markedSuspended = () =>
      new SubscriptionBuilder()
        .withTrialEndsAt(null)
        .withItems([hotsite()])
        .withSuspension('NON_PAYMENT', SUSPENDED_AT)
        .withPurgeRequestedAt(new Date())
        .build();

    it.each(['REQUESTED', 'IN_PROGRESS', 'FAILED'] as const)(
      'refuses with PURGE_IN_PROGRESS while the job is %s: no charge, no provider call, nothing saved',
      async (status) => {
        const subscription = markedSuspended();
        await h.subscriptions.save(subscription);
        h.purgeJobs.saved.push(
          new TenantPurgeJobBuilder()
            .withTenantId(subscription.tenantId)
            .withStatus(status)
            .build(),
        );
        const create = jest.spyOn(h.provider, 'createCharge');

        await expect(reactivate(subscription)).rejects.toBeInstanceOf(PurgeInProgressError);

        expect(await openRecovery(subscription)).toBeNull();
        expect(create).not.toHaveBeenCalled();
        expect((await stored(subscription)).status).toBe('SUSPENDED');
      },
    );

    it('refuses with REACTIVATE_NOT_ALLOWED (PURGED) once the purge is COMPLETED', async () => {
      const subscription = markedSuspended();
      await h.subscriptions.save(subscription);
      h.purgeJobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('COMPLETED')
          .build(),
      );

      await expect(reactivate(subscription)).rejects.toMatchObject({ reason: 'PURGED' });
    });

    it('refuses a scheduled-cancel reactivation too (the refusal comes before the path is chosen)', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withItems([hotsite()])
        .withAnchorDay(1)
        .withTrialEndsAt(null)
        .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), MARCH_END)
        .withCancelAt(MARCH_END)
        .withNextDueDate('2026-05-01')
        .withPurgeRequestedAt(new Date())
        .build();
      await h.subscriptions.save(subscription);

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(PurgeInProgressError);
      expect((await stored(subscription)).cancelAt).not.toBeNull();
    });

    it('unmarked_subscription_never_reads_the_job', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.subscriptions.save(subscription);
      await h.accounts.save(
        new BillingAccountBuilder().withTenantId(subscription.tenantId).build(),
      );
      const spy = jest.spyOn(h.purgeJobs, 'findLatestByTenant');

      await expect(reactivate(subscription)).rejects.toBeInstanceOf(BillingAddressRequiredError);

      expect(spy).not.toHaveBeenCalled();
    });
  });
});
