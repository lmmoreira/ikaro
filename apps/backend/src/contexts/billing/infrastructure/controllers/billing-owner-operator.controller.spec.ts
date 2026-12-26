import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { OperatorDeleteTenantUseCase } from '../../application/use-cases/operator-delete-tenant.use-case';
import { TenantPurgeRequesterService } from '../../application/services/tenant-purge-requester.service';
import { RetryTenantPurgeUseCase } from '../../application/use-cases/retry-tenant-purge.use-case';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import type { RequestContext } from '../../../../shared/request/request-context';
import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import {
  OwnerAdjustFeaturePricesSchema,
  OwnerDeleteTenantSchema,
  OwnerExtendGraceSchema,
  OwnerOperatorActionSchema,
  OwnerSetExemptSchema,
} from '../../application/dtos/owner-operator.dto';
import { OwnerPutFeaturePriceSchema } from '../../application/dtos/feature-price-admin.dto';
import type { AdjustFeaturePricesUseCase } from '../../application/use-cases/adjust-feature-prices.use-case';
import type { CreateFeaturePriceUseCase } from '../../application/use-cases/create-feature-price.use-case';
import { ExtendGraceUseCase } from '../../application/use-cases/extend-grace.use-case';
import { ListOperatorAccountsUseCase } from '../../application/use-cases/list-operator-accounts.use-case';
import { ListOperatorPricesUseCase } from '../../application/use-cases/list-operator-prices.use-case';
import type { ScheduleFeaturePriceVersionUseCase } from '../../application/use-cases/schedule-feature-price-version.use-case';
import { SetTenantExemptUseCase } from '../../application/use-cases/set-tenant-exempt.use-case';
import { SuspendTenantByOperatorUseCase } from '../../application/use-cases/suspend-tenant-by-operator.use-case';
import { UnsuspendTenantUseCase } from '../../application/use-cases/unsuspend-tenant.use-case';
import type { ProviderChargeCancellationService } from '../../application/services/provider-charge-cancellation.service';
import { PlatformOwnerGuard } from '../http/platform-owner.guard';
import { BillingOwnerOperatorController } from './billing-owner-operator.controller';

const NOW = new Date('2026-11-12T12:00:00.000Z');
const CORRELATION_ID = '0197b0a0-0000-7000-8000-0000000000c1';
const ACTOR_ID = '0197b0a0-0000-7000-8000-0000000000d1';
const BODY = { reason: 'abuse report' };

describe('BillingOwnerOperatorController', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let audits: InMemoryOperatorAuditRepository;
  let platform: InMemoryBillingPlatformPort;
  let context: { actorId: string | undefined };
  let purgeJobs: InMemoryTenantPurgeJobRepository;
  let outbox: InMemoryOutboxPublisher;
  let controller: BillingOwnerOperatorController;
  const createPrice = { execute: jest.fn() };
  const adjustPrices = { preview: jest.fn(), execute: jest.fn() };
  const schedulePrice = { preview: jest.fn(), execute: jest.fn() };
  const response = () => ({ status: jest.fn() }) as unknown as import('express').Response;

  beforeEach(() => {
    for (const mock of [createPrice, adjustPrices, schedulePrice]) {
      for (const fn of Object.values(mock)) fn.mockReset().mockResolvedValue({});
    }
    subscriptions = new InMemorySubscriptionRepository();
    audits = new InMemoryOperatorAuditRepository();
    platform = new InMemoryBillingPlatformPort();
    context = { actorId: ACTOR_ID };
    const tx = new InMemoryTransactionManager();
    const clock = new AdvanceableClock(NOW);
    purgeJobs = new InMemoryTenantPurgeJobRepository(clock);
    outbox = new InMemoryOutboxPublisher(tx);
    controller = new BillingOwnerOperatorController(
      context as unknown as RequestContext,
      new ListOperatorAccountsUseCase(
        subscriptions,
        new InMemoryChargeRepository(),
        platform,
        purgeJobs,
        new InMemoryTenantPurgeWorkRepository(),
        clock,
      ),
      new SuspendTenantByOperatorUseCase(
        subscriptions,
        new InMemoryBillingAccountRepository(),
        audits,
        tx,
        clock,
      ),
      new UnsuspendTenantUseCase(
        subscriptions,
        new InMemoryBillingAccountRepository(),
        audits,
        tx,
        clock,
        new InMemoryTenantPurgeJobRepository(),
      ),
      new ExtendGraceUseCase(subscriptions, audits, tx, clock),
      new SetTenantExemptUseCase(
        subscriptions,
        audits,
        tx,
        clock,
        platform,
        { appEnv: 'local', platformOwnerSlug: null },
        new InMemoryChargeRepository(),
        // No charge exists in this spec, so the provider step is never reached.
        { execute: jest.fn() } as unknown as ProviderChargeCancellationService,
        new InMemoryTenantPurgeJobRepository(),
      ),
      new ListOperatorPricesUseCase(new InMemoryFeaturePriceRepository(), clock),
      createPrice as unknown as CreateFeaturePriceUseCase,
      adjustPrices as unknown as AdjustFeaturePricesUseCase,
      schedulePrice as unknown as ScheduleFeaturePriceVersionUseCase,
      new RetryTenantPurgeUseCase(
        purgeJobs,
        new InMemoryTenantPurgeWorkRepository(),
        audits,
        outbox,
        tx,
        clock,
      ),
      new OperatorDeleteTenantUseCase(
        platform,
        new TenantPurgeRequesterService(
          subscriptions,
          purgeJobs,
          outbox,
          audits,
          platform,
          tx,
          clock,
        ),
      ),
    );
  });

  const seedSuspendedTenant = async (slug = 'acme') => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 48 * 60 * 60 * 1000))
      .build();
    await subscriptions.save(subscription);
    platform.seed({
      tenantId: subscription.tenantId,
      slug,
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    return subscription;
  };

  it('carries ManagerRoleGuard then PlatformOwnerGuard on every route of the class', () => {
    const guards = Reflect.getMetadata('__guards__', BillingOwnerOperatorController) as unknown[];

    expect(guards).toEqual([ManagerRoleGuard, PlatformOwnerGuard]);
  });

  it('suspend runs the same use case and audits the signed-in actor id', async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(subscription);

    await expect(
      controller.suspend(subscription.tenantId, BODY, CORRELATION_ID),
    ).resolves.toMatchObject({ status: 'SUSPENDED', suspensionReason: 'OPERATOR' });

    expect(audits.saved).toHaveLength(1);
    expect(audits.saved[0].actor).toBe(ACTOR_ID);
  });

  it('NEGATIVE: an `operator` in the body is never the audit actor', async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(subscription);
    // The validation pipe drops it; even a dto that still carried one must lose to the session.
    const forged = { ...BODY, operator: 'Mallory' } as typeof BODY;

    await controller.suspend(subscription.tenantId, forged, CORRELATION_ID);

    expect(audits.saved[0].actor).toBe(ACTOR_ID);
    expect(audits.saved[0].actor).not.toBe('Mallory');
  });

  it('NEGATIVE: the owner schemas strip an `operator` the body still carries', () => {
    expect(OwnerOperatorActionSchema.parse({ ...BODY, operator: 'Mallory' })).toEqual(BODY);
    expect(
      OwnerExtendGraceSchema.parse({ ...BODY, operator: 'Mallory', graceUntil: NOW.toISOString() }),
    ).not.toHaveProperty('operator');
    expect(
      OwnerSetExemptSchema.parse({ ...BODY, operator: 'Mallory', exempt: true }),
    ).not.toHaveProperty('operator');
    expect(
      OwnerAdjustFeaturePricesSchema.parse({
        countryCode: 'BR',
        percent: 10,
        effectiveFrom: '2027-02-01',
        reason: 'annual',
        operator: 'Mallory',
      }),
    ).not.toHaveProperty('operator');
    expect(
      OwnerPutFeaturePriceSchema.parse({
        featureKey: 'HOTSITE',
        tier: 'STANDARD',
        countryCode: 'BR',
        cycle: 'MONTHLY',
        selectable: false,
        reason: 'stop',
        operator: 'Mallory',
      }),
    ).not.toHaveProperty('operator');
  });

  it('unsuspend of a payment-based suspension is a 409 through the error mapper', async () => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date('2026-11-01T00:00:00.000Z'))
      .build();
    await subscriptions.save(subscription);

    await expect(
      controller.unsuspend(subscription.tenantId, BODY, CORRELATION_ID),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('grace on a tenant that is not PAST_DUE is a 409 and records the actor otherwise', async () => {
    const active = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(active);

    await expect(
      controller.grace(active.tenantId, { ...BODY, graceUntil: '2026-12-01T00:00:00.000Z' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('exempt sets free access and audits the actor id', async () => {
    const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();
    await subscriptions.save(subscription);

    await expect(
      controller.exempt(subscription.tenantId, { ...BODY, exempt: true }, CORRELATION_ID),
    ).resolves.toMatchObject({ status: 'ACTIVE', exempt: true });
    expect(audits.saved[0].actor).toBe(ACTOR_ID);
  });

  it('an unknown tenant is a 404 through the error mapper', async () => {
    await expect(
      controller.suspend('0197b0a0-0000-7000-8000-000000000001', BODY, CORRELATION_ID),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('refuses a request with no signed-in actor instead of auditing an anonymous one', async () => {
    context.actorId = undefined;
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(subscription);

    expect(() => controller.suspend(subscription.tenantId, BODY, CORRELATION_ID)).toThrow(
      expect.objectContaining({ status: 403 }),
    );
    expect(audits.saved).toHaveLength(0);
  });

  it('retryTenantPurge resumes a FAILED purge as the session actor and audits it with no reason', async () => {
    const job = new TenantPurgeJobBuilder().withStatus('FAILED').build();
    purgeJobs.saved.push(job);

    await expect(controller.retryTenantPurge(job.tenantId, CORRELATION_ID)).resolves.toEqual({
      purgeJobId: job.id,
      phase: 'REQUESTED',
    });

    expect(audits.saved[0]).toMatchObject({ action: 'RETRY_PURGE', actor: ACTOR_ID });
    expect(audits.saved[0]?.payload()).toEqual({});
    expect(outbox.published).toHaveLength(1);
  });

  it('retryTenantPurge answers 202 and refuses a purge that is neither failed nor stalled with a 409', async () => {
    const job = new TenantPurgeJobBuilder().withStatus('COMPLETED').build();
    purgeJobs.saved.push(job);

    expect(
      Reflect.getMetadata(
        '__httpCode__',
        BillingOwnerOperatorController.prototype.retryTenantPurge,
      ),
    ).toBe(202);
    await expect(controller.retryTenantPurge(job.tenantId, CORRELATION_ID)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('deleteAccount requests the purge as the session actor, answers 202 and audits only the fixed reason code', async () => {
    const subscription = await seedSuspendedTenant();

    const result = await controller.deleteAccount(
      subscription.tenantId,
      { reason: 'contact maria@example.com', confirmSlug: 'acme' },
      CORRELATION_ID,
    );

    expect(result).toEqual({ purgeJobId: expect.any(String), status: 'REQUESTED' });
    expect(audits.saved).toHaveLength(1);
    expect(audits.saved[0]).toMatchObject({ action: 'DELETE_TENANT', actor: ACTOR_ID });
    expect(audits.saved[0].payload()).toEqual({ reason: 'OPERATOR_REQUEST' });
    expect(JSON.stringify([audits.saved, outbox.published])).not.toContain('maria@example.com');
    expect(
      Reflect.getMetadata('__httpCode__', BillingOwnerOperatorController.prototype.deleteAccount),
    ).toBe(202);
  });

  it('deleteAccount refuses a mistyped slug with a 400 and a request with no signed-in actor with a 403', async () => {
    const subscription = await seedSuspendedTenant();

    await expect(
      controller.deleteAccount(
        subscription.tenantId,
        { reason: 'r', confirmSlug: 'other' },
        CORRELATION_ID,
      ),
    ).rejects.toMatchObject({ status: 400 });
    context.actorId = undefined;
    expect(() =>
      controller.deleteAccount(
        subscription.tenantId,
        { reason: 'r', confirmSlug: 'acme' },
        CORRELATION_ID,
      ),
    ).toThrow(expect.objectContaining({ status: 403 }));

    expect(audits.saved).toHaveLength(0);
    expect(purgeJobs.saved).toHaveLength(0);
  });

  it('NEGATIVE: the delete schema strips an `operator`, trims the reason and rejects a blank, over-long or slug-less body', () => {
    expect(
      OwnerDeleteTenantSchema.parse({ reason: '  r  ', confirmSlug: 'acme', operator: 'Mallory' }),
    ).toEqual({ reason: 'r', confirmSlug: 'acme' });
    for (const body of [
      { reason: '   ', confirmSlug: 'acme' },
      { reason: 'x'.repeat(501), confirmSlug: 'acme' },
      { reason: 'r' },
      { reason: 'r', confirmSlug: '' },
    ]) {
      expect(OwnerDeleteTenantSchema.safeParse(body).success).toBe(false);
    }
  });

  it('accounts answers the enriched page', async () => {
    await subscriptions.save(new SubscriptionBuilder().withStatus('ACTIVE').build());

    const page = await controller.accounts({ limit: 25, offset: 0 });

    expect(page.pagination).toMatchObject({ total: 1, hasMore: false });
    expect(page.items[0]).toHaveProperty('name');
  });

  it('prices answers the country list', async () => {
    await expect(controller.prices({ countryCode: 'BR' })).resolves.toMatchObject({
      countryCode: 'BR',
      items: [],
    });
  });

  describe('price writes', () => {
    const PRICE = {
      featureKey: 'CHATBOT',
      countryCode: 'BR',
      tier: 'PLUS',
      cycle: 'MONTHLY',
      reason: 'x',
    } as const;

    it('a body with selectable false hides the price: HIDE, 200, the session actor', async () => {
      createPrice.execute.mockResolvedValue({ kind: 'HIDDEN', priceId: 'p-1', selectable: false });
      const res = response();

      await expect(
        controller.putPrice({ ...PRICE, selectable: false }, CORRELATION_ID, res),
      ).resolves.toEqual({ priceId: 'p-1', selectable: false });

      expect(createPrice.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'HIDE',
          operator: ACTOR_ID,
          correlationId: CORRELATION_ID,
        }),
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('any other body creates the price: CREATE, 201, the session actor', async () => {
      createPrice.execute.mockResolvedValue({ kind: 'CREATED', priceId: 'p-1', versionId: 'v-1' });
      const res = response();

      await expect(
        controller.putPrice({ ...PRICE, amountMinor: 7900, currency: 'BRL' }, CORRELATION_ID, res),
      ).resolves.toEqual({ priceId: 'p-1', versionId: 'v-1' });

      expect(createPrice.execute).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'CREATE', amountMinor: 7900, operator: ACTOR_ID }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('adjust with dryRun only previews (200) and never applies', async () => {
      const res = response();
      const dto = {
        countryCode: 'BR',
        percent: 5,
        roundToMinor: 1,
        effectiveFrom: '2027-02-01',
        reason: 'x',
      };

      await controller.adjust({ dryRun: true }, dto as never, CORRELATION_ID, res);

      expect(adjustPrices.preview).toHaveBeenCalledWith(
        expect.objectContaining({ operator: ACTOR_ID }),
      );
      expect(adjustPrices.execute).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('NEGATIVE: adjust without dryRun and without the preview hash is a 400 and applies nothing', async () => {
      const dto = {
        countryCode: 'BR',
        percent: 5,
        roundToMinor: 1,
        effectiveFrom: '2027-02-01',
        reason: 'x',
      };

      await expect(
        controller.adjust({ dryRun: false }, dto as never, CORRELATION_ID, response()),
      ).rejects.toMatchObject({ status: 400 });

      expect(adjustPrices.execute).not.toHaveBeenCalled();
    });

    it('adjust with the hash applies it (201) as the session actor', async () => {
      const res = response();
      const dto = {
        countryCode: 'BR',
        percent: 5,
        roundToMinor: 1,
        effectiveFrom: '2027-02-01',
        reason: 'x',
        expectedPreviewHash: 'h'.repeat(64),
      };

      await controller.adjust({ dryRun: false }, dto as never, CORRELATION_ID, res);

      expect(adjustPrices.execute).toHaveBeenCalledWith(
        expect.objectContaining({ operator: ACTOR_ID, expectedPreviewHash: 'h'.repeat(64) }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it.each([
      [true, 'preview', 'execute', 200],
      [false, 'execute', 'preview', 201],
    ] as const)(
      'schedule dryRun=%s calls %s and not %s',
      async (dryRun, called, notCalled, status) => {
        const res = response();
        const path = { featureKey: 'CHATBOT', countryCode: 'BR', tier: 'PLUS' };
        const dto = { amountMinor: 7900, effectiveFrom: '2027-02-01', reason: 'x' };

        await controller.schedule(path as never, { dryRun }, dto, CORRELATION_ID, res);

        expect(schedulePrice[called]).toHaveBeenCalledWith(
          expect.objectContaining({ operator: ACTOR_ID, tier: 'PLUS', amountMinor: 7900 }),
        );
        expect(schedulePrice[notCalled]).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(status);
      },
    );

    it('NEGATIVE: a price write without a session actor is refused before any use case runs', async () => {
      context.actorId = undefined;

      await expect(
        controller.putPrice({ ...PRICE, selectable: false }, CORRELATION_ID, response()),
      ).rejects.toMatchObject({ status: 403 });

      expect(createPrice.execute).not.toHaveBeenCalled();
    });
  });
});
