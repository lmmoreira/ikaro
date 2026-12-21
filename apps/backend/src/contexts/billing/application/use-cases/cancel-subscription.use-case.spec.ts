import { localDateEndUTC } from '../../../../shared/utils/calendar-date';
import { ChargeBuilder, SubscriptionBuilder } from '../../../../test/builders/billing';
import { createCancelHarness } from '../../../../test/infrastructure/billing-cancel-harness';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import {
  AlreadyCancellingError,
  CancelNotAllowedError,
} from '../../domain/errors/subscription-lifecycle.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import { GetBillingSummaryUseCase } from './get-billing-summary.use-case';

const ZONE = 'America/Sao_Paulo';
const LONG_AGO = new Date('2026-01-01T03:00:00Z');
// The harness clock is 2026-03-10 12:00 local. The current period was paid and ends on 03-31, so
// the next period starts on 04-01.
const MARCH_END = localDateEndUTC('2026-03-31', ZONE);
const CORRELATION = 'corr-cancel';

function active(): Subscription {
  return new SubscriptionBuilder()
    .withStatus('ACTIVE')
    .withTrialEndsAt(null)
    .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), MARCH_END)
    .withNextDueDate('2026-05-01')
    .build();
}

describe('CancelSubscriptionUseCase (UC-133)', () => {
  let h: ReturnType<typeof createCancelHarness>;

  const cancel = (subscription: Subscription) =>
    h.cancel.execute({ tenantId: subscription.tenantId, correlationId: CORRELATION });
  const published = () => h.outbox.published.map((envelope) => envelope.eventName);
  const stored = async (subscription: Subscription) =>
    (await h.subscriptions.findByTenantId(subscription.tenantId))!;
  const charge = async (subscription: Subscription, id: string) =>
    (await h.charges.findById(subscription.tenantId, id))!;

  beforeEach(() => {
    h = createCancelHarness();
  });

  describe('ACTIVE: access continues to the end of the last paid period', () => {
    it('schedules the cancel at the paid period end, cancels the unpaid next invoice at the provider and publishes SubscriptionCancelled once', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const next = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });

      const result = await cancel(subscription);

      expect(result).toEqual({ cancelAt: MARCH_END.toISOString() });
      expect((await stored(subscription)).cancelAt).toEqual(MARCH_END);
      expect((await stored(subscription)).status).toBe('ACTIVE');
      const cancelled = await charge(subscription, next.id);
      expect(cancelled.status).toBe('CANCELED');
      expect(cancelled.providerCancelPending).toBe(false);
      expect(published()).toEqual(['SubscriptionCancelled']);
    });

    it('uses the end of a next period that is already paid, not the current one, and keeps that paid invoice', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const paid = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-04-01', '2026-04-30')
        .withDueDate('2026-04-01')
        .withPaid('PIX', new Date('2026-03-09T12:00:00Z'))
        .build();
      await h.charges.save(paid);

      const result = await cancel(subscription);

      expect(result).toEqual({ cancelAt: localDateEndUTC('2026-04-30', ZONE).toISOString() });
      expect((await charge(subscription, paid.id)).status).toBe('PAID');
    });

    it('keeps a paid recovery month: the cancel date is the period end, not an older paid invoice', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withTrialEndsAt(null)
        .withCurrentPeriod(new Date('2026-03-05T12:00:00Z'), localDateEndUTC('2026-04-04', ZONE))
        .withNextDueDate('2026-04-05')
        .build();
      await h.seedTenant(subscription);
      const old = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-01-01', '2026-01-31')
        .withDueDate('2026-01-01')
        .withPaid('PIX', new Date('2025-12-30T12:00:00Z'))
        .build();
      await h.charges.save(old);

      const result = await cancel(subscription);

      expect(result).toEqual({ cancelAt: localDateEndUTC('2026-04-04', ZONE).toISOString() });
    });

    it('leaves an older unpaid invoice (a period that starts before the paid end) payable', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const older = await h.seedCharge(subscription, {
        period: ['2026-03-01', '2026-03-31'],
        dueDate: '2026-03-01',
        status: 'OVERDUE',
      });

      await cancel(subscription);

      expect((await charge(subscription, older.id)).status).toBe('OVERDUE');
    });

    it('answers success and keeps the provider cancel flagged when the provider is down (A2)', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const next = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });
      h.provider.failNextCall('UNAVAILABLE');

      const result = await cancel(subscription);

      expect(result).toEqual({ cancelAt: MARCH_END.toISOString() });
      const cancelled = await charge(subscription, next.id);
      expect(cancelled.status).toBe('CANCELED');
      expect(cancelled.providerCancelPending).toBe(true);
    });

    it('treats a next invoice the provider says was just paid as the payment (UC-114 step 4)', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const next = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });
      h.provider.simulatePayment(next.providerChargeId!, 'PIX');

      const result = await cancel(subscription);

      // The answer is the committed date, not the one decided before the provider said "paid".
      expect(result).toEqual({ cancelAt: localDateEndUTC('2026-04-30', ZONE).toISOString() });
      expect((await charge(subscription, next.id)).status).toBe('PAID');
      // The manager paid for April: access runs to its end, not to the end of March the cancel
      // was first scheduled at (the payment moves the scheduled end, the cancel stays scheduled).
      expect((await stored(subscription)).cancelAt).toEqual(localDateEndUTC('2026-04-30', ZONE));
      expect((await stored(subscription)).status).toBe('ACTIVE');
    });

    it('a late payment on the invoice this cancel closed (provider cancel failed, the payer paid anyway) keeps access to the paid period end', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const next = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });
      h.provider.failNextCall('UNAVAILABLE');
      await cancel(subscription);
      expect((await charge(subscription, next.id)).status).toBe('CANCELED');

      h.provider.simulatePayment(next.providerChargeId!, 'PIX');
      await h.cancellation.execute({
        tenantId: subscription.tenantId,
        chargeIds: [next.id],
        correlationId: 'corr-late',
      });

      expect((await charge(subscription, next.id)).status).toBe('PAID');
      expect((await stored(subscription)).cancelAt).toEqual(localDateEndUTC('2026-04-30', ZONE));
    });
  });

  describe('immediate cancels: nothing was paid (A3)', () => {
    it('PAST_DUE is suspended with reason CANCELED, its open charge cancelled, no recovery charge issued', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('PAST_DUE')
        .withTrialEndsAt(null)
        // A paid period that still runs: only the PAST_DUE rule makes this cancel immediate.
        .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), MARCH_END)
        .build();
      await h.seedTenant(subscription);
      const overdue = await h.seedCharge(subscription, {
        period: ['2026-03-01', '2026-03-31'],
        dueDate: '2026-03-01',
        status: 'OVERDUE',
      });

      const result = await cancel(subscription);

      expect(result).toEqual({ status: 'SUSPENDED', cancelAt: null });
      const now = await stored(subscription);
      expect([now.status, now.suspensionReason]).toEqual(['SUSPENDED', 'CANCELED']);
      expect((await charge(subscription, overdue.id)).status).toBe('CANCELED');
      expect(
        await h.charges.findOpenRecoveryBySubscription(subscription.tenantId, subscription.id),
      ).toBeNull();
      expect(published()).toEqual(['SubscriptionCancelled', 'SubscriptionSuspended']);
    });

    it('an unpaid trial is suspended at once and its first invoice cancelled', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(new Date('2026-03-20T03:00:00Z'))
        .withNextDueDate('2026-04-20')
        .build();
      await h.seedTenant(subscription);
      const first = await h.seedCharge(subscription, {
        period: ['2026-03-20', '2026-04-19'],
        dueDate: '2026-03-20',
      });

      const result = await cancel(subscription);

      expect(result).toEqual({ status: 'SUSPENDED', cancelAt: null });
      expect((await stored(subscription)).suspensionReason).toBe('CANCELED');
      expect((await charge(subscription, first.id)).status).toBe('CANCELED');
    });

    it('a paid period of an earlier lifecycle (exempted, then cleared) does not schedule a fresh unpaid trial: it is suspended at once', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(new Date('2026-03-24T03:00:00Z'))
        .withNextDueDate('2026-04-24')
        .build();
      await h.seedTenant(subscription);
      // Paid before the exemption and still running past the harness clock (03-10): without the
      // lifecycle bound it would answer a cancelAt of 03-31.
      await h.charges.save(
        new ChargeBuilder()
          .withTenantId(subscription.tenantId)
          .withSubscriptionId(subscription.id)
          .withPeriod('2026-03-01', '2026-03-31')
          .withDueDate('2026-03-01')
          .withPaid('PIX', new Date('2026-02-28T12:00:00Z'))
          .build(),
      );

      const result = await cancel(subscription);

      expect(result).toEqual({ status: 'SUSPENDED', cancelAt: null });
    });

    it('a subscription whose paid period already ended is suspended at once, never given a cancelAt in the past', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withTrialEndsAt(null)
        .withCurrentPeriod(new Date('2026-02-01T03:00:00Z'), localDateEndUTC('2026-03-09', ZONE))
        .withNextDueDate('2026-03-10')
        .build();
      await h.seedTenant(subscription);

      const result = await cancel(subscription);

      expect(result).toEqual({ status: 'SUSPENDED', cancelAt: null });
    });
  });

  describe('a payment the provider step finds changes the committed state, and the answer follows it', () => {
    const unpaidTrialWithInvoicePaidAtProvider = async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(new Date('2026-03-20T03:00:00Z'))
        .withNextDueDate('2026-04-20')
        .build();
      await h.seedTenant(subscription);
      const first = await h.seedCharge(subscription, {
        period: ['2026-03-20', '2026-04-19'],
        dueDate: '2026-03-20',
      });
      h.provider.simulatePayment(first.providerChargeId!, 'PIX');
      return subscription;
    };

    it('an unpaid trial whose first invoice was paid at the provider: the payment undid the immediate suspension, so the cancel is asked again and scheduled at the paid end', async () => {
      const subscription = await unpaidTrialWithInvoicePaidAtProvider();

      const result = await cancel(subscription);

      expect(result).toEqual({ cancelAt: localDateEndUTC('2026-04-19', ZONE).toISOString() });
      const now = await stored(subscription);
      expect([now.status, now.cancelAt]).toEqual(['ACTIVE', localDateEndUTC('2026-04-19', ZONE)]);
    });

    it('a failed provider step (its own read fails before anything is paid) leaves the committed cancel and answers with it', async () => {
      const subscription = await unpaidTrialWithInvoicePaidAtProvider();
      jest.spyOn(h.subscriptions, 'findFreshByTenantId').mockRejectedValue(new Error('db blip'));

      await expect(cancel(subscription)).resolves.toEqual({ status: 'SUSPENDED', cancelAt: null });
      expect((await stored(subscription)).status).toBe('SUSPENDED');
    });

    it('a failed read AFTER the payment is applied fails the request, never reports the cancellation the payment undid', async () => {
      const subscription = await unpaidTrialWithInvoicePaidAtProvider();
      const read = h.subscriptions.findFreshByTenantId.bind(h.subscriptions);
      let reads = 0;
      jest.spyOn(h.subscriptions, 'findFreshByTenantId').mockImplementation((tenantId) => {
        reads += 1;
        // The provider step's own read passes; the read that builds the answer fails.
        return reads === 1 ? read(tenantId) : Promise.reject(new Error('db blip'));
      });

      await expect(cancel(subscription)).rejects.toThrow('db blip');

      const now = await stored(subscription);
      expect([now.status, now.cancelAt]).toEqual(['ACTIVE', null]);
      expect(h.charges.saved.map((charge) => charge.status)).toEqual(['PAID']);
    });
  });

  describe('a trial whose first invoice is paid keeps access to the end of that paid period', () => {
    it('schedules the cancel at the first period end, not at the trial end, and the trial still ends as usual', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(new Date('2026-03-20T03:00:00Z'))
        .withNextDueDate('2026-04-20')
        .build();
      await h.seedTenant(subscription);
      const first = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-03-20', '2026-04-19')
        .withDueDate('2026-03-20')
        .withPaid('PIX', new Date('2026-03-08T12:00:00Z'))
        .build();
      await h.charges.save(first);

      const result = await cancel(subscription);

      expect(result).toEqual({ cancelAt: localDateEndUTC('2026-04-19', ZONE).toISOString() });
      expect((await stored(subscription)).status).toBe('TRIALING');
      expect(published()).toEqual(['SubscriptionCancelled']);
    });
  });

  describe('the charge lock (B-C1) after the subscription lock', () => {
    it('locks every charge it closes in one batched, tenant-scoped call and cancels all of them', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const april = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });
      const may = await h.seedCharge(subscription, {
        period: ['2026-05-01', '2026-05-31'],
        dueDate: '2026-05-01',
      });
      const lock = jest.spyOn(h.charges, 'findByIdsForUpdate');

      await cancel(subscription);

      expect(lock).toHaveBeenCalledTimes(1);
      expect(lock.mock.calls[0]![0]).toBe(subscription.tenantId);
      expect([...lock.mock.calls[0]![1]].sort()).toEqual([april.id, may.id].sort());
      expect((await charge(subscription, april.id)).status).toBe('CANCELED');
      expect((await charge(subscription, may.id)).status).toBe('CANCELED');
    });

    it('a charge that became PAID between the read and the lock is not cancelled and does not fail the cancel', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const next = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });
      const settled = new ChargeBuilder()
        .withId(next.id)
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-04-01', '2026-04-30')
        .withDueDate('2026-04-01')
        .withPaid('PIX', new Date('2026-03-10T14:00:00Z'))
        .build();
      jest.spyOn(h.charges, 'findByIdsForUpdate').mockResolvedValueOnce([settled]);

      await expect(cancel(subscription)).resolves.toMatchObject({ cancelAt: expect.any(String) });

      expect(settled.status).toBe('PAID');
    });
  });

  describe('refusals: nothing changes', () => {
    it('already cancelling → AlreadyCancellingError (A1)', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCancelAt(MARCH_END)
        .build();
      await h.seedTenant(subscription);

      await expect(cancel(subscription)).rejects.toBeInstanceOf(AlreadyCancellingError);

      expect(published()).toEqual([]);
    });

    it.each([
      [
        'a suspended subscription',
        () => new SubscriptionBuilder().withSuspension('NON_PAYMENT', LONG_AGO),
      ],
      ['an exempt subscription', () => new SubscriptionBuilder().withExempt(true)],
    ])('%s has nothing to cancel → CancelNotAllowedError', async (_label, build) => {
      const subscription = build().build();
      await h.seedTenant(subscription);

      await expect(cancel(subscription)).rejects.toBeInstanceOf(CancelNotAllowedError);

      expect(published()).toEqual([]);
      expect((await stored(subscription)).cancelAt).toBeNull();
    });
  });

  // M26-S40: the cancel page shows `cancelEffectiveAt` before the click. For the same stored state
  // it must be exactly what the cancel then schedules (null when it is immediate); a payment landing
  // in between is the POST's to decide (the committed-answer tests above).
  describe('the billing summary previews the date the cancel schedules', () => {
    const seedPaidPeriod = (subscription: Subscription, from: string, to: string, paidOn: string) =>
      h.charges.save(
        new ChargeBuilder()
          .withTenantId(subscription.tenantId)
          .withSubscriptionId(subscription.id)
          .withPeriod(from, to)
          .withDueDate(from)
          .withPaid('PIX', new Date(paidOn))
          .build(),
      );
    const previewed = async (subscription: Subscription): Promise<string | null> => {
      const summary = await new GetBillingSummaryUseCase(
        h.subscriptions,
        h.accounts,
        h.charges,
        h.prices,
        h.clock,
        h.purgeFlag,
      ).execute({ tenantId: subscription.tenantId });
      if (summary.provisioning) throw new Error('the tenant was seeded, so it is not provisioning');
      return summary.cancelEffectiveAt;
    };
    const seeded = async (subscription: Subscription): Promise<Subscription> => {
      await h.seedTenant(subscription);
      return subscription;
    };

    const scenarios: ReadonlyArray<[string, () => Promise<Subscription>]> = [
      ['an active tenant with its current period paid', () => seeded(active())],
      [
        'an active tenant whose next period is already paid',
        async () => {
          const subscription = await seeded(active());
          await seedPaidPeriod(subscription, '2026-04-01', '2026-04-30', '2026-03-09T12:00:00Z');
          return subscription;
        },
      ],
      [
        'a paid recovery month (the end lives only on the subscription)',
        async () => {
          const subscription = await seeded(
            new SubscriptionBuilder()
              .withStatus('ACTIVE')
              .withTrialEndsAt(null)
              .withCurrentPeriod(
                new Date('2026-03-05T12:00:00Z'),
                localDateEndUTC('2026-04-04', ZONE),
              )
              .withNextDueDate('2026-04-05')
              .build(),
          );
          await seedPaidPeriod(subscription, '2026-01-01', '2026-01-31', '2025-12-30T12:00:00Z');
          return subscription;
        },
      ],
      [
        'a trial whose first invoice is paid',
        async () => {
          const subscription = await seeded(
            new SubscriptionBuilder()
              .withStatus('TRIALING')
              .withTrialEndsAt(new Date('2026-03-20T03:00:00Z'))
              .withNextDueDate('2026-04-20')
              .build(),
          );
          await seedPaidPeriod(subscription, '2026-03-20', '2026-04-19', '2026-03-09T12:00:00Z');
          return subscription;
        },
      ],
      [
        'an unpaid trial (an immediate cancel)',
        () =>
          seeded(
            new SubscriptionBuilder()
              .withStatus('TRIALING')
              .withTrialEndsAt(new Date('2026-03-20T03:00:00Z'))
              .withNextDueDate('2026-04-20')
              .build(),
          ),
      ],
      [
        'a PAST_DUE tenant (an immediate cancel, even with a paid period still running)',
        () =>
          seeded(
            new SubscriptionBuilder()
              .withStatus('PAST_DUE')
              .withTrialEndsAt(null)
              .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), MARCH_END)
              .build(),
          ),
      ],
      [
        'a fresh trial after an exemption, with a paid period of the earlier lifecycle',
        async () => {
          const subscription = await seeded(
            new SubscriptionBuilder()
              .withStatus('TRIALING')
              .withTrialEndsAt(new Date('2026-03-24T03:00:00Z'))
              .withNextDueDate('2026-04-24')
              .build(),
          );
          await seedPaidPeriod(subscription, '2026-03-01', '2026-03-31', '2026-02-28T12:00:00Z');
          return subscription;
        },
      ],
    ];

    it.each(scenarios)(
      '%s: the preview is the date the cancel schedules',
      async (_label, setup) => {
        const subscription = await setup();

        const preview = await previewed(subscription);
        const result = await cancel(subscription);

        expect(preview).toBe(result.cancelAt);
      },
    );
  });

  it("only ever touches the caller's tenant: another tenant's subscription and invoice are untouched", async () => {
    const mine = active();
    const theirs = active();
    await h.seedTenant(mine);
    await h.seedTenant(theirs);
    const theirInvoice = await h.seedCharge(theirs, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
    });

    await cancel(mine);

    expect((await stored(theirs)).cancelAt).toBeNull();
    expect((await charge(theirs, theirInvoice.id)).status).toBe('PENDING');
  });

  it('answers not found for a tenant with no subscription', async () => {
    await expect(
      h.cancel.execute({
        tenantId: '0197b0a0-0000-7000-8000-0000000000ff',
        correlationId: CORRELATION,
      }),
    ).rejects.toBeInstanceOf(BillingTenantNotFoundError);
  });
});
