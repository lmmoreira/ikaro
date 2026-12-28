import { AppLogger } from '../../../../shared/observability/app-logger';
import { BatchEraser } from '../../../../shared/purge/batch-eraser';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { TenantPurgeCompletionPublisher } from '../../../../shared/purge/tenant-purge-completion.publisher';
import { PURGE_TIME_BUDGET_MS } from '../../../../shared/purge/tenant-purge-kit.constants';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import { TenantPurgeWorkTransitions } from '../../../../shared/purge/tenant-purge-work.transitions';
import {
  ChargeBuilder,
  ProviderCustomerIdentityBuilder,
  SubscriptionBuilder,
} from '../../../../test/builders/billing';
import type { Charge } from '../../domain/charge.aggregate';
import { AdvancingSleeper } from '../../../../test/infrastructure/advancing-sleeper';
import {
  createSweepHarness,
  SWEEP_NOW,
} from '../../../../test/infrastructure/billing-sweep-harness';
import { InMemoryTenantPurgeDispatchValidator } from '../../../../test/infrastructure/in-memory-tenant-purge-dispatch-validator';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import {
  AMBIGUOUS_CREATION_GRACE_MINUTES,
  PROVIDER_CREATION_LEASE_MINUTES,
  PURGE_PROVIDER_MAX_ATTEMPTS,
  PURGE_PROVIDER_OUTAGE_STREAK,
  PURGE_PROVIDER_WARNING_ID_CAP,
} from '../../domain/billing-constants';
import { ProviderRequestError } from '../../domain/errors/billing-provider.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import { PurgeProviderChargeSettler } from '../services/purge-provider-charge-settler.service';
import { PurgeProviderTenantDataUseCase } from './purge-provider-tenant-data.use-case';

function build() {
  const h = createSweepHarness();
  const workRepo = new InMemoryTenantPurgeWorkRepository();
  const transitions = new TenantPurgeWorkTransitions(
    h.txManager,
    workRepo,
    h.clock,
    h.outbox,
    new TenantPurgeCompletionPublisher(h.outbox),
  );
  const work = new TenantPurgeWorkService(
    new InMemoryTenantPurgeDispatchValidator(),
    h.txManager,
    workRepo,
    h.clock,
    transitions,
    new BatchEraser(),
  );
  const settler = new PurgeProviderChargeSettler(
    h.charges,
    h.subscriptions,
    h.txManager,
    h.registry,
    h.cancellation,
    h.ambiguousResolver,
  );
  const sleeper = new AdvancingSleeper(h.clock);
  const useCase = new PurgeProviderTenantDataUseCase(work, settler, h.charges, h.clock, sleeper);
  return { h, useCase, sleeper, workRepo, settler };
}

type World = ReturnType<typeof build>;

const JOB_ID = 'job-1';

describe('PurgeProviderTenantDataUseCase', () => {
  let world: World;
  let subscription: Subscription;
  let warn: jest.SpyInstance;

  beforeEach(async () => {
    world = build();
    warn = jest.spyOn(AppLogger.prototype, 'warn').mockImplementation(() => undefined);
    subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date('2026-03-09T12:00:00Z'))
      .withItems([world.h.hotsiteItem()])
      .withPurgeRequestedAt(SWEEP_NOW)
      .build();
    await world.h.seedTenant(subscription);
  });

  afterEach(() => jest.restoreAllMocks());

  const run = () =>
    world.useCase.execute({
      tenantId: subscription.tenantId,
      purgeJobId: JOB_ID,
      correlationId: 'corr-1',
      reason: 'OPERATOR_REQUEST',
    });
  // Redeliveries until the step completes (a continuation is the kit's normal way to span the budget).
  const runToCompletion = async () => {
    for (let delivery = 0; delivery < 20; delivery += 1) {
      const result = await run();
      if (result.status !== 'CONTINUED') return result;
    }
    throw new Error('the step never completed');
  };
  const completions = (): TenantPurgeContextCompleted[] =>
    world.h.outbox.published.filter(
      (event): event is TenantPurgeContextCompleted => event instanceof TenantPurgeContextCompleted,
    );
  const completionData = () => completions().at(-1)?.data;
  const openCharge = (period: [string, string] = ['2026-03-01', '2026-03-31']) =>
    world.h.seedCharge(subscription, { dueDate: '2026-03-12', period });
  const incompleteLogs = () =>
    warn.mock.calls.filter(([message]) => message === 'billing_purge_provider_incomplete');

  it('cancels every open charge on the first pass: one completion, no warning, the counts match', async () => {
    const period = await openCharge();
    const recovery = await world.h.seedCharge(subscription, {
      dueDate: '2026-03-12',
      kind: 'RECOVERY',
    });

    await expect(run()).resolves.toEqual({ status: 'COMPLETED' });

    for (const charge of [period, recovery]) {
      expect(charge.status).toBe('CANCELED');
      expect(charge.providerCancelPending).toBe(false);
      expect(world.h.provider.charges.get(charge.providerChargeId!)?.state).toBe('CANCELED');
    }
    expect(completions()).toHaveLength(1);
    expect(completionData()).toMatchObject({
      participant: 'PROVIDER',
      counts: { found: 2, cancelled: 2, paid: 0, unresolved: 0 },
    });
    expect(completionData()?.metadata).toBeUndefined();
    expect(incompleteLogs()).toHaveLength(0);
    expect(world.sleeper.waits).toEqual([]);
  });

  it('a tenant with nothing unresolved completes with no provider call', async () => {
    await expect(run()).resolves.toEqual({ status: 'COMPLETED' });

    expect(world.h.provider.cancelCalls).toBe(0);
    expect(completionData()).toMatchObject({
      counts: { found: 0, cancelled: 0, paid: 0, unresolved: 0 },
    });
  });

  it('cancel fails twice then succeeds: exactly 3 passes, 2 s then 4 s apart, completes clean', async () => {
    const charge = await openCharge();
    world.h.provider.failCalls('UNAVAILABLE', 2);

    await run();

    expect(world.h.provider.cancelCalls).toBe(3);
    expect(world.sleeper.waits).toEqual([2_000, 4_000]);
    expect(charge.providerCancelPending).toBe(false);
    expect(completionData()?.metadata).toBeUndefined();
    expect(completionData()).toMatchObject({ counts: { found: 1, cancelled: 1, unresolved: 0 } });
  });

  it('cancel always fails: exactly N passes, completes with the warning and the ids, one incomplete line, no throw', async () => {
    const charge = await openCharge();
    world.h.provider.failCalls('UNAVAILABLE');

    await expect(runToCompletion()).resolves.toEqual({ status: 'COMPLETED' });

    expect(world.h.provider.cancelCalls).toBe(PURGE_PROVIDER_MAX_ATTEMPTS);
    expect(world.sleeper.waits).toEqual([2_000, 4_000, 8_000, 16_000]);
    expect(completionData()).toMatchObject({
      counts: { found: 1, cancelled: 0, paid: 0, unresolved: 1 },
      metadata: {
        warning: 'OPEN_CHARGES_NOT_CANCELLED',
        chargeIds: [charge.id],
        totalUnresolved: 1,
        paymentUnverifiedIds: [],
        totalPaymentUnverified: 0,
      },
    });
    expect(incompleteLogs()).toHaveLength(1);
    expect(incompleteLogs()[0][1]).toMatchObject({
      event: 'billing_purge_provider_incomplete',
      tenantId: subscription.tenantId,
      purgeJobId: JOB_ID,
      unresolved: 1,
    });
    expect(charge.providerCancelPending).toBe(true);
  });

  it('a replay of the completed step keeps the warning and calls the provider no more', async () => {
    await openCharge();
    world.h.provider.failCalls('UNAVAILABLE');
    await runToCompletion();
    const calls = world.h.provider.cancelCalls;

    await expect(run()).resolves.toEqual({ status: 'REPLAYED' });

    expect(world.h.provider.cancelCalls).toBe(calls);
    expect(completions()).toHaveLength(2);
    expect(completions()[1].data).toEqual(completions()[0].data);
    expect(incompleteLogs()).toHaveLength(1);
  });

  it('three consecutive outages end a pass early: the rest of the pass would only time out', async () => {
    for (let i = 0; i < 5; i += 1) {
      await world.h.seedCharge(subscription, {
        dueDate: '2026-03-12',
        period: [`2026-0${i + 1}-01`, `2026-0${i + 1}-28`],
      });
    }
    world.h.provider.failCalls('UNAVAILABLE');
    const callsAtEachWait: number[] = [];
    const wait = world.sleeper.wait.bind(world.sleeper);
    jest.spyOn(world.sleeper, 'wait').mockImplementation(async (ms) => {
      callsAtEachWait.push(world.h.provider.cancelCalls);
      return wait(ms);
    });

    await runToCompletion();

    const streak = PURGE_PROVIDER_OUTAGE_STREAK;
    expect(callsAtEachWait.slice(0, 4)).toEqual([streak, streak * 2, streak * 3, streak * 4]);
    expect(completionData()).toMatchObject({ counts: { found: 5, unresolved: 5 } });
  });

  it('a payment that landed at the provider is counted paid once it is applied, never lost, never reactivating', async () => {
    const charge = await openCharge();
    world.h.provider.simulatePayment(charge.providerChargeId!, 'PIX');

    await run();

    expect(charge.status).toBe('PAID');
    expect(subscription.status).toBe('SUSPENDED');
    expect(completionData()).toMatchObject({
      counts: { found: 1, cancelled: 0, paid: 1, unresolved: 0 },
    });
    expect(completionData()?.metadata).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'billing_payment_during_purge: return the payment by hand',
      expect.objectContaining({ chargeId: charge.id }),
    );
  });

  it('a paid fact the local state refuses stays unresolved: PAYMENT_UNVERIFIED with its own log line, no cancel or refund instruction', async () => {
    const charge = await openCharge();
    world.h.provider.simulatePayment(charge.providerChargeId!, 'PIX');
    jest.spyOn(world.h.applyFact, 'execute').mockResolvedValue('ILLEGAL');

    await runToCompletion();

    expect(charge.status).not.toBe('PAID');
    expect(completionData()).toMatchObject({
      counts: { paid: 0, unresolved: 1 },
      metadata: {
        warning: 'OPEN_CHARGES_NOT_CANCELLED',
        paymentUnverifiedIds: [charge.id],
        totalPaymentUnverified: 1,
      },
    });
    const unverified = warn.mock.calls.filter(([m]) =>
      String(m).startsWith('billing_purge_payment_unverified'),
    );
    expect(unverified.length).toBeGreaterThan(0);
    expect(unverified).toHaveLength(1);
  });

  it('no adapter serves the profile: no provider call and no retry, the open charges are still cancelled locally, the warning stands', async () => {
    const charge = await openCharge();
    jest.spyOn(world.h.registry, 'tryResolve').mockReturnValue(null);

    await run();

    expect(world.h.provider.cancelCalls).toBe(0);
    expect(world.sleeper.waits).toEqual([]);
    expect(charge.status).toBe('CANCELED');
    expect(completionData()).toMatchObject({
      counts: { found: 1, unresolved: 1 },
      metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: [charge.id] },
    });
  });

  describe('an ambiguous creation (cancelled in flight, no provider id)', () => {
    const seedAmbiguous = async (attemptedMinutesAgo: number) => {
      const charge = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withStatus('CANCELED')
        .withCreationAttempts(1, new Date(SWEEP_NOW.getTime() - attemptedMinutesAgo * 60_000))
        .build();
      await world.h.charges.save(charge);
      return charge;
    };

    it('an attempt old enough to trust "nothing found" is abandoned by the lookup, never by creating a charge', async () => {
      await seedAmbiguous(PROVIDER_CREATION_LEASE_MINUTES + AMBIGUOUS_CREATION_GRACE_MINUTES + 1);
      const createSpy = jest.spyOn(world.h.provider, 'createCharge');

      await expect(run()).resolves.toEqual({ status: 'COMPLETED' });

      expect(createSpy).not.toHaveBeenCalled();
      expect(world.h.provider.cancelCalls).toBe(0);
      expect(completionData()).toMatchObject({ counts: { found: 1, unresolved: 0 } });
      expect(completionData()?.metadata).toBeUndefined();
    });

    const orphanInvoice = async (charge: Charge) => {
      const { providerCustomerId } = await world.h.provider.ensureCustomer(
        subscription.tenantId,
        new ProviderCustomerIdentityBuilder().withTaxId('11144477735', 'CPF').build(),
        null,
      );
      // `createCharge` ran after the creation service stored the customer: the resolver reads it.
      await world.h.accounts.assignProviderCustomer(
        subscription.tenantId,
        'ASAAS',
        providerCustomerId,
      );
      const created = await world.h.provider.createCharge({
        merchantProfileKey: 'BRL_FAKE',
        providerCustomerId,
        dueDate: '2026-03-17',
        lines: [{ description: 'HOTSITE STANDARD', amountMinor: charge.amount.amountMinor }],
        currency: 'BRL',
        taxBehavior: 'INCLUSIVE',
        customerLocation: { countryCode: 'BR' },
        description: 'orphan',
        externalReference: charge.id,
        returnUrl: 'https://app.ikaro.test/dashboard/billing',
      });
      return created.providerChargeId;
    };
    const oldEnough = PROVIDER_CREATION_LEASE_MINUTES + AMBIGUOUS_CREATION_GRACE_MINUTES + 1;

    it('an orphan invoice found PAID is applied as a payment, never reported as a clean cancellation', async () => {
      const charge = await seedAmbiguous(oldEnough);
      world.h.provider.simulatePayment(await orphanInvoice(charge), 'PIX');

      await expect(runToCompletion()).resolves.toEqual({ status: 'COMPLETED' });

      expect((await world.h.charges.findById(charge.tenantId, charge.id))?.status).toBe('PAID');
      expect(completionData()).toMatchObject({
        counts: { found: 1, cancelled: 0, paid: 1, unresolved: 0 },
      });
    });

    it('an orphan invoice found payable is cancelled at the provider and leaves nothing flagged', async () => {
      const charge = await seedAmbiguous(oldEnough);
      const providerChargeId = await orphanInvoice(charge);

      await expect(runToCompletion()).resolves.toEqual({ status: 'COMPLETED' });

      expect(world.h.provider.charges.get(providerChargeId)?.state).toBe('CANCELED');
      const stored = await world.h.charges.findById(charge.tenantId, charge.id);
      expect(stored?.providerCancelPending).toBe(false);
      expect(completionData()).toMatchObject({ counts: { found: 1, paid: 0, unresolved: 0 } });
    });

    it('a recent attempt is still WAITING after every pass: it stays unresolved and the step ends with the warning', async () => {
      const charge = await seedAmbiguous(1);

      await expect(runToCompletion()).resolves.toEqual({ status: 'COMPLETED' });

      expect(completionData()).toMatchObject({
        counts: { found: 1, unresolved: 1 },
        metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: [charge.id] },
      });
    });
  });

  it('the provider is never called while a transaction is active, and nothing is deleted', async () => {
    await openCharge();
    const inTransaction: boolean[] = [];
    const original = world.h.provider.cancelCharge.bind(world.h.provider);
    jest.spyOn(world.h.provider, 'cancelCharge').mockImplementation(async (id) => {
      inTransaction.push(world.h.txManager.isInTransaction);
      return original(id);
    });
    const before = world.h.provider.charges.size;

    await run();

    expect(inTransaction).toEqual([false]);
    expect(world.h.provider.charges.size).toBe(before);
    expect(world.h.charges.saved.length).toBeGreaterThan(0);
  });

  it('a failure that is not the provider’s propagates, so the bus retries it', async () => {
    await openCharge();
    jest.spyOn(world.h.charges, 'save').mockRejectedValueOnce(new Error('connection lost'));

    await expect(run()).rejects.toThrow('connection lost');
    expect(completions()).toHaveLength(0);
  });

  describe('the delivery budget', () => {
    // A provider call that takes `ms` of the delivery's budget and then fails as an outage.
    const slowFailure = (ms: number) =>
      jest.spyOn(world.h.provider, 'cancelCharge').mockImplementation(async () => {
        world.h.clock.advanceMs(ms);
        throw new ProviderRequestError('UNAVAILABLE');
      });

    it('a backoff longer than what is left ends the delivery as CONTINUED, the next resumes at the same pass', async () => {
      await openCharge();
      const failing = slowFailure(PURGE_TIME_BUDGET_MS - 1_000);

      await expect(run()).resolves.toEqual({ status: 'CONTINUED' });
      expect(failing).toHaveBeenCalledTimes(1);
      expect(
        world.workRepo.get({
          tenantId: subscription.tenantId,
          jobId: JOB_ID,
          participant: 'PROVIDER',
        })?.checkpoint,
      ).toMatchObject({
        completedPasses: 1,
      });

      failing.mockRestore();
      world.h.provider.failCalls('UNAVAILABLE', 1);
      await expect(run()).resolves.toEqual({ status: 'COMPLETED' });
      // Pass 1 (first delivery), pass 2 (fails), pass 3 (succeeds): the first pass was not repeated.
      expect(world.h.provider.cancelCalls).toBe(2);
      expect(world.sleeper.waits).toEqual([2_000, 4_000]);
    });

    it('more failing charges than one delivery can attempt: the next delivery resumes at the cursor, none starves', async () => {
      const charges = [];
      for (let i = 0; i < 3; i += 1) {
        charges.push(
          await world.h.seedCharge(subscription, {
            dueDate: '2026-03-12',
            period: [`2026-0${i + 1}-01`, `2026-0${i + 1}-28`],
          }),
        );
      }
      const attempted: string[] = [];
      const original = world.h.provider.cancelCharge.bind(world.h.provider);
      jest.spyOn(world.h.provider, 'cancelCharge').mockImplementation(async (id) => {
        attempted.push(id);
        if (attempted.length <= 3) {
          world.h.clock.advanceMs(15_000);
          throw new ProviderRequestError('NOT_CANCELLABLE');
        }
        return original(id);
      });

      await expect(run()).resolves.toEqual({ status: 'CONTINUED' });
      expect(attempted).toHaveLength(2);

      await expect(run()).resolves.toEqual({ status: 'COMPLETED' });
      const ids = [...charges]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((c) => c.providerChargeId);
      // Pass 1 attempted each charge once, in id order, across the two deliveries.
      expect(attempted.slice(0, 3)).toEqual(ids);
    });

    it('a crash after the payment was saved and before the count was recovers it as paid on resume', async () => {
      const charge = await openCharge();
      world.h.provider.simulatePayment(charge.providerChargeId!, 'PIX');
      // The real settle runs once, then the process dies before the checkpoint records the payment.
      const real = world.settler.settle.bind(world.settler);
      jest.spyOn(world.settler, 'settle').mockImplementationOnce(async (c, correlationId) => {
        await real(c, correlationId);
        throw new Error('process died after the payment was saved');
      });

      await expect(run()).rejects.toThrow('process died');
      await expect(run()).resolves.toEqual({ status: 'COMPLETED' });

      expect(charge.status).toBe('PAID');
      expect(completionData()).toMatchObject({
        counts: { found: 1, cancelled: 0, paid: 1, unresolved: 0 },
      });
    });

    it('a crash after a pass boundary and before any call does not spend an attempt', async () => {
      await openCharge();
      world.h.provider.failCalls('UNAVAILABLE');
      const wait = jest
        .spyOn(world.sleeper, 'wait')
        .mockRejectedValueOnce(new Error('process died'));

      await expect(run()).rejects.toThrow('process died');
      expect(world.h.provider.cancelCalls).toBe(1);
      wait.mockRestore();
      await runToCompletion();

      expect(world.h.provider.cancelCalls).toBe(PURGE_PROVIDER_MAX_ATTEMPTS);
    });
  });

  it('lists at most the warning cap of ids but the exact total, and the result stays inside the 16 KB cap', async () => {
    const total = PURGE_PROVIDER_WARNING_ID_CAP + 20;
    for (let i = 0; i < total; i += 1) {
      await world.h.seedCharge(subscription, {
        dueDate: '2026-03-12',
        period: [`${2000 + i}-01-01`, `${2000 + i}-01-31`],
      });
    }
    world.h.provider.failCalls('UNAVAILABLE');

    await expect(runToCompletion()).resolves.toEqual({ status: 'COMPLETED' });

    const data = completionData();
    expect(data?.metadata?.chargeIds as string[]).toHaveLength(PURGE_PROVIDER_WARNING_ID_CAP);
    expect(data?.metadata?.totalUnresolved).toBe(total);
    expect(data?.counts).toMatchObject({ found: total, unresolved: total });
    expect(JSON.stringify(data).length).toBeLessThan(16_384);
  });
});
