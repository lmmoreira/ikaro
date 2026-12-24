import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import {
  ChargeBuilder,
  SubscriptionBuilder,
  TenantPurgeJobBuilder,
} from '../../../../test/builders/billing';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import type { ProviderChargeCancellationService } from '../services/provider-charge-cancellation.service';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import {
  BillingTenantNotFoundError,
  ExemptProtectedError,
} from '../../domain/errors/billing-domain.error';
import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import { SetTenantExemptUseCase } from './set-tenant-exempt.use-case';

const NOW = new Date('2026-11-12T12:00:00.000Z');
const SUSPENDED_AT = new Date('2026-11-01T08:00:00.000Z');
const OWNER_SLUG = 'ikaro';
const INPUT = { operator: 'Ana Souza', reason: 'partner account', correlationId: 'corr-req-3' };

describe('SetTenantExemptUseCase', () => {
  let outbox: InMemoryOutboxPublisher;
  let subscriptions: InMemorySubscriptionRepository;
  let audits: InMemoryOperatorAuditRepository;
  let platform: InMemoryBillingPlatformPort;
  let charges: InMemoryChargeRepository;
  let purgeJobs: InMemoryTenantPurgeJobRepository;
  let cancelAtProvider: jest.Mock;
  let useCase: SetTenantExemptUseCase;

  beforeEach(() => {
    const txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    audits = new InMemoryOperatorAuditRepository();
    platform = new InMemoryBillingPlatformPort();
    charges = new InMemoryChargeRepository(outbox);
    purgeJobs = new InMemoryTenantPurgeJobRepository();
    cancelAtProvider = jest.fn().mockResolvedValue({});
    useCase = new SetTenantExemptUseCase(
      subscriptions,
      audits,
      txManager,
      new AdvanceableClock(NOW),
      platform,
      { appEnv: 'local', platformOwnerSlug: OWNER_SLUG },
      charges,
      // The use case calls only `execute` on this service, and this spec asserts that call; the real
      // service needs a provider registry and four repositories that nothing here reads (its own
      // behaviour is covered by provider-charge-cancellation.service.spec.ts and the cancel and
      // reactivate integration spec), so the double carries just that one method.
      { execute: cancelAtProvider } as unknown as ProviderChargeCancellationService,
      purgeJobs,
    );
  });

  const seedTenant = (slug: string, tenantId: string): void =>
    platform.seed({
      tenantId,
      slug,
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt: NOW,
    });

  it('sets exempt on a trialing tenant: ACTIVE and exempt, audited', async () => {
    const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();
    await subscriptions.save(subscription);

    const result = await useCase.execute({
      tenantId: subscription.tenantId,
      ...INPUT,
      exempt: true,
    });

    expect(result).toMatchObject({ status: 'ACTIVE', exempt: true });
    expect(audits.saved[0]).toMatchObject({ action: 'SET_EXEMPT', details: { exempt: true } });
    expect(outbox.published).toHaveLength(0);
  });

  it('reactivates a suspended tenant without payment and publishes SubscriptionReactivated (UC-137 A3)', async () => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', SUSPENDED_AT)
      .build();
    await subscriptions.save(subscription);

    const result = await useCase.execute({
      tenantId: subscription.tenantId,
      ...INPUT,
      exempt: true,
    });

    expect(result).toMatchObject({ status: 'ACTIVE', suspensionReason: null, exempt: true });
    expect(outbox.published).toHaveLength(1);
    expect(outbox.published[0]).toMatchObject({
      eventName: 'SubscriptionReactivated',
      data: { suspendedAt: SUSPENDED_AT.toISOString(), reactivatedAt: NOW.toISOString() },
    });
  });

  describe('open charges (UC-137 step 1, M26-S20)', () => {
    const open = (
      subscription: { tenantId: string; id: string },
      providerChargeId: string | null,
    ) => {
      const builder = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-12-01', '2026-12-31')
        .withDueDate('2026-12-01');
      return (
        providerChargeId ? builder.withProviderReady('ASAAS', providerChargeId) : builder
      ).build();
    };

    it('cancels every open charge locally, flags the ones the provider knows and cancels them there after commit, with no event of its own', async () => {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await subscriptions.save(subscription);
      const known = open(subscription, 'pay_known');
      const unknown = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .asRecovery()
        .build();
      await charges.save(known);
      await charges.save(unknown);
      outbox.published.length = 0;
      const lock = jest.spyOn(charges, 'findByIdsForUpdate');

      await useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt: true });

      const stored = async (id: string) => (await charges.findById(subscription.tenantId, id))!;
      expect([
        (await stored(known.id)).status,
        (await stored(known.id)).providerCancelPending,
      ]).toEqual(['CANCELED', true]);
      expect([
        (await stored(unknown.id)).status,
        (await stored(unknown.id)).providerCancelPending,
      ]).toEqual(['CANCELED', false]);
      // One batched, tenant-scoped lock over every open charge.
      expect(lock).toHaveBeenCalledTimes(1);
      expect(lock.mock.calls[0]![0]).toBe(subscription.tenantId);
      expect([...lock.mock.calls[0]![1]].sort()).toEqual([known.id, unknown.id].sort());
      expect(cancelAtProvider).toHaveBeenCalledTimes(1);
      expect(cancelAtProvider).toHaveBeenCalledWith({
        tenantId: subscription.tenantId,
        chargeIds: [known.id],
        correlationId: INPUT.correlationId,
      });
      // No email-triggering event of any kind: an exempt subscription is never emailed about billing.
      expect(outbox.published).toHaveLength(0);
    });

    it('leaves a paid charge and another tenant’s open charge alone', async () => {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
      const other = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await subscriptions.save(subscription);
      await subscriptions.save(other);
      const paid = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPaid('PIX', NOW)
        .build();
      const theirs = open(other, 'pay_theirs');
      await charges.save(paid);
      await charges.save(theirs);

      await useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt: true });

      expect((await charges.findById(subscription.tenantId, paid.id))!.status).toBe('PAID');
      expect((await charges.findById(other.tenantId, theirs.id))!.status).toBe('PENDING');
      expect(cancelAtProvider).not.toHaveBeenCalled();
    });

    it('does not touch charges when clearing exempt, nor when the tenant is already exempt', async () => {
      const exempt = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
      await subscriptions.save(exempt);
      seedTenant('lavacar', exempt.tenantId);
      const stray = open(exempt, 'pay_stray');
      await charges.save(stray);

      await useCase.execute({ tenantId: exempt.tenantId, ...INPUT, exempt: true });
      await useCase.execute({ tenantId: exempt.tenantId, ...INPUT, exempt: false });

      expect((await charges.findById(exempt.tenantId, stray.id))!.status).toBe('PENDING');
      expect(cancelAtProvider).not.toHaveBeenCalled();
    });

    it('answers success when the provider step fails: the local cancel is committed and reconcile retries', async () => {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await subscriptions.save(subscription);
      const known = open(subscription, 'pay_known');
      await charges.save(known);
      cancelAtProvider.mockRejectedValueOnce(new Error('provider down'));

      await expect(
        useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt: true }),
      ).resolves.toMatchObject({ exempt: true });

      expect((await charges.findById(subscription.tenantId, known.id))!.providerCancelPending).toBe(
        true,
      );
    });
  });

  it('clears exempt into a fresh trial and audits it', async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
    await subscriptions.save(subscription);
    seedTenant('lavacar', subscription.tenantId);

    const result = await useCase.execute({
      tenantId: subscription.tenantId,
      ...INPUT,
      exempt: false,
    });

    expect(result).toMatchObject({ status: 'TRIALING', exempt: false });
    expect(audits.saved[0]).toMatchObject({ details: { exempt: false } });
  });

  it("refuses to clear exempt on Ikaro's own tenant with no audit row", async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
    await subscriptions.save(subscription);
    seedTenant(OWNER_SLUG, subscription.tenantId);

    await expect(
      useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt: false }),
    ).rejects.toThrow(ExemptProtectedError);

    expect(audits.saved).toHaveLength(0);
  });

  it('is a no-op with no audit row when the tenant is already in the requested state', async () => {
    const exempt = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
    const paying = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(exempt);
    await subscriptions.save(paying);
    seedTenant('lavacar', exempt.tenantId);
    seedTenant('outro', paying.tenantId);

    await useCase.execute({ tenantId: exempt.tenantId, ...INPUT, exempt: true });
    await useCase.execute({ tenantId: paying.tenantId, ...INPUT, exempt: false });

    expect(audits.saved).toHaveLength(0);
  });

  it("never touches another tenant's subscription: a request for tenant B leaves tenant A alone", async () => {
    const tenantA = new SubscriptionBuilder().withStatus('TRIALING').build();
    await subscriptions.save(tenantA);
    outbox.published.length = 0;

    await expect(
      useCase.execute({
        tenantId: '0197b0a0-0000-7000-8000-0000000000b2',
        ...INPUT,
        exempt: true,
      }),
    ).rejects.toThrow(BillingTenantNotFoundError);

    expect(subscriptions.saved[0]).toMatchObject({ status: 'TRIALING', exempt: false });
    expect(audits.saved).toHaveLength(0);
    expect(outbox.published).toHaveLength(0);
  });

  it('does not look the tenant up when setting exempt (only a clear needs the owner check)', async () => {
    const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();
    await subscriptions.save(subscription);

    await useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt: true });

    expect(platform.lookups).toHaveLength(0);
  });

  describe('a tenant with a purge requested (UC-134 A1)', () => {
    const purged = () =>
      new SubscriptionBuilder()
        .withSuspension('OPERATOR', SUSPENDED_AT)
        .withPurgeRequestedAt(new Date(NOW.getTime() - 60_000))
        .build();

    it.each([
      ['set', true],
      ['clear', false],
    ] as const)(
      'refuses to %s exempt while the purge job is in flight, and writes nothing',
      async (_name, exempt) => {
        const subscription = purged();
        await subscriptions.save(subscription);
        // A clear first looks the tenant up (the owner check), so the platform knows it.
        seedTenant('some-tenant', subscription.tenantId);
        purgeJobs.saved.push(
          new TenantPurgeJobBuilder()
            .withTenantId(subscription.tenantId)
            .withStatus('IN_PROGRESS')
            .build(),
        );
        const before = subscriptions.saved.length;

        await expect(
          useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt }),
        ).rejects.toBeInstanceOf(PurgeInProgressError);

        expect(audits.saved).toHaveLength(0);
        expect(outbox.published).toHaveLength(0);
        expect(cancelAtProvider).not.toHaveBeenCalled();
        expect(subscriptions.saved).toHaveLength(before);
      },
    );

    it('refuses with REACTIVATE_NOT_ALLOWED once the purge is COMPLETED', async () => {
      const subscription = purged();
      await subscriptions.save(subscription);
      purgeJobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('COMPLETED')
          .build(),
      );

      await expect(
        useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt: true }),
      ).rejects.toMatchObject({ reason: 'PURGED' });
      expect(audits.saved).toHaveLength(0);
    });

    it('never reads the job for an unmarked subscription', async () => {
      const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();
      await subscriptions.save(subscription);
      const spy = jest.spyOn(purgeJobs, 'findLatestByTenant');

      await useCase.execute({ tenantId: subscription.tenantId, ...INPUT, exempt: true });

      expect(spy).not.toHaveBeenCalled();
    });
  });
});
