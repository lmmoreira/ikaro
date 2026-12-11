import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { ProviderHealthBuilder, SubscriptionBuilder } from '../../../../test/builders/billing';
import {
  createSelfHealHarness,
  SWEEP_NOW,
} from '../../../../test/infrastructure/billing-self-heal-harness';
import { MerchantProfileKeyNotAllowedError } from '../../domain/errors/billing-provider.errors';

describe('SelfHealJob (UC-140)', () => {
  let h: ReturnType<typeof createSelfHealHarness>;

  beforeEach(() => {
    h = createSelfHealHarness();
  });

  const run = () => h.selfHeal.run({ correlationId: 'corr-1' });

  const seedOldTenantWithoutSubscription = (): string => {
    const tenantId = uuidv7();
    h.platform.seed({
      tenantId,
      slug: `t-${tenantId.slice(-8)}`,
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt: new Date(SWEEP_NOW.getTime() - 3_600_000),
      isActive: true,
    });
    return tenantId;
  };

  it('runs the five steps and returns each result', async () => {
    const tenantId = seedOldTenantWithoutSubscription();
    await h.subscriptions.save(new SubscriptionBuilder().build());

    const result = await run();

    expect(result.repair).toMatchObject({ ok: true, value: { repaired: 1 } });
    expect(result.release).toEqual({ ok: true, value: { released: 0 } });
    expect(result.ambiguous).toMatchObject({ ok: true, value: { scanned: 0, resolved: 0 } });
    expect(result.health).toMatchObject({ ok: true });
    expect(result.freeze).toMatchObject({ ok: true });
    expect(await h.subscriptions.findByTenantId(tenantId)).not.toBeNull();
  });

  // M26-S36: the "billing job did not run" alert counts this line, one per run, so its name is pinned.
  it('logs its one billing_self_heal_run line per run, carrying the five step results', async () => {
    const logged = jest.spyOn(AppLogger.prototype, 'log').mockImplementation();
    await h.subscriptions.save(new SubscriptionBuilder().build());

    await run();

    const lines = logged.mock.calls.filter(([message]) => message === 'billing_self_heal_run');
    expect(lines).toHaveLength(1);
    expect(Object.keys(lines[0][1] as object).sort()).toEqual([
      'ambiguous',
      'correlationId',
      'freeze',
      'health',
      'release',
      'repair',
    ]);
    logged.mockRestore();
  });

  // M26-S36: the "missing subscription" alert counts this line per `tenantId` (two within 3 hours).
  it('logs one billing_self_heal_repair_failed line per tenant it could not repair, with the tenant id', async () => {
    const tenantId = seedOldTenantWithoutSubscription();
    await h.subscriptions.save(new SubscriptionBuilder().build());
    jest.spyOn(h.createTrial, 'execute').mockRejectedValue(new Error('no price list'));
    const error = jest.spyOn(AppLogger.prototype, 'error').mockImplementation();

    await expect(run()).rejects.toThrow('no price list');

    expect(error).toHaveBeenCalledWith(
      'billing_self_heal_repair_failed',
      undefined,
      expect.objectContaining({ tenantId, correlationId: 'corr-1', error: 'no price list' }),
    );
    error.mockRestore();
  });

  it('one step failing does not stop the others, and the run rethrows the failure afterwards', async () => {
    const tenantId = seedOldTenantWithoutSubscription();
    await h.subscriptions.save(new SubscriptionBuilder().build());
    jest.spyOn(h.release, 'execute').mockRejectedValue(new Error('db down'));
    const health = jest.spyOn(h.checkHealth, 'execute');

    await expect(run()).rejects.toThrow('db down');

    expect(await h.subscriptions.findByTenantId(tenantId)).not.toBeNull();
    expect(health).toHaveBeenCalled();
  });

  it('a failing ambiguous-creation step does not stop the health or freeze steps, and the run rethrows it', async () => {
    await h.subscriptions.save(new SubscriptionBuilder().build());
    jest.spyOn(h.resolveAmbiguous, 'execute').mockRejectedValue(new Error('charges down'));
    const health = jest.spyOn(h.checkHealth, 'execute');

    await expect(run()).rejects.toThrow('charges down');

    expect(health).toHaveBeenCalled();
  });

  it('a charge the ambiguous step could not resolve fails the step but not the others', async () => {
    await h.subscriptions.save(new SubscriptionBuilder().build());
    const failure = new Error('one charge threw');
    jest.spyOn(h.resolveAmbiguous, 'execute').mockResolvedValue({
      scanned: 1,
      resolved: 0,
      abandoned: 0,
      waiting: 0,
      left: 0,
      skipped: 0,
      failed: 1,
      truncated: false,
      failures: [failure],
    });
    const health = jest.spyOn(h.checkHealth, 'execute');

    await expect(run()).rejects.toBe(failure);

    expect(health).toHaveBeenCalled();
  });

  it('a failing repair does not stop the release, health or freeze steps', async () => {
    seedOldTenantWithoutSubscription();
    await h.subscriptions.save(new SubscriptionBuilder().build());
    jest.spyOn(h.repair, 'execute').mockRejectedValue(new Error('platform down'));
    const release = jest.spyOn(h.release, 'execute');
    const freeze = jest.spyOn(h.evaluateFreeze, 'execute');

    await expect(run()).rejects.toThrow('platform down');

    expect(release).toHaveBeenCalledTimes(1);
    expect(freeze).toHaveBeenCalled();
  });

  it('a tenant whose repair fails is reported as a failed run (so the message is nacked)', async () => {
    seedOldTenantWithoutSubscription();
    await h.subscriptions.save(new SubscriptionBuilder().build());
    jest.spyOn(h.createTrial, 'execute').mockRejectedValue(new Error('no price list'));

    await expect(run()).rejects.toThrow('no price list');
  });

  it('with the freeze active, the status sweep suspends nobody until a reconcile success clears it', async () => {
    const subscription = new SubscriptionBuilder().build();
    await h.subscriptions.save(subscription);
    await h.health.save(
      new ProviderHealthBuilder()
        .withMerchantProfileKey(subscription.merchantProfileKey)
        .withLastReconcileOkAt(new Date(SWEEP_NOW.getTime() - 30 * 3_600_000))
        .build(),
    );

    await run();
    expect(await h.health.listFrozenKeys()).toEqual([subscription.merchantProfileKey]);

    await h.health.recordReconcileOk(
      subscription.merchantProfileKey,
      new Date(SWEEP_NOW.getTime() + 60_000),
      false,
    );
    h.clock.advanceMs(120_000);
    await run();
    expect(await h.health.listFrozenKeys()).toEqual([]);
  });

  it('no subscription and no provider_health row anywhere: nothing is frozen', async () => {
    await run();

    expect(await h.health.listFrozenKeys()).toEqual([]);
    expect(h.health.saved).toHaveLength(0);
  });

  describe('a provider account no adapter serves yet (a staging sandbox key before M26-S37)', () => {
    it('is skipped and logged at warn: the run succeeds and only the served account is checked', async () => {
      const warn = jest.spyOn(AppLogger.prototype, 'warn').mockImplementation();
      const error = jest.spyOn(AppLogger.prototype, 'error').mockImplementation();
      await h.subscriptions.save(new SubscriptionBuilder().build());
      await h.subscriptions.save(
        new SubscriptionBuilder().withMerchantProfileKey('BRL_ASAAS_SANDBOX').build(),
      );
      const health = jest.spyOn(h.checkHealth, 'execute');
      const freeze = jest.spyOn(h.evaluateFreeze, 'execute');

      const result = await run();

      expect(result.health).toMatchObject({ ok: true });
      expect(result.freeze).toMatchObject({ ok: true });
      expect(health).toHaveBeenCalledTimes(1);
      expect(health).toHaveBeenCalledWith(
        expect.objectContaining({ merchantProfileKey: 'BRL_FAKE' }),
      );
      expect(freeze).toHaveBeenCalledTimes(1);
      expect(await h.health.findByKey('BRL_ASAAS_SANDBOX')).toBeNull();
      expect(warn).toHaveBeenCalledWith('billing_provider_not_supported: skipped', {
        merchantProfileKey: 'BRL_ASAAS_SANDBOX',
      });
      expect(error).not.toHaveBeenCalled();
    });
  });

  // Only "no adapter" is skipped: a key the environment forbids fails its own account, loudly,
  // while the served one is still checked in the same run.
  it('a key the environment forbids fails the run but never hides the served account', async () => {
    jest.spyOn(AppLogger.prototype, 'error').mockImplementation();
    await h.subscriptions.save(new SubscriptionBuilder().build());
    await h.subscriptions.save(
      new SubscriptionBuilder().withMerchantProfileKey('BRL_ASAAS_LIVE').build(),
    );
    const health = jest.spyOn(h.checkHealth, 'execute');

    await expect(run()).rejects.toBeInstanceOf(MerchantProfileKeyNotAllowedError);

    expect(health).toHaveBeenCalledWith(
      expect.objectContaining({ merchantProfileKey: 'BRL_FAKE' }),
    );
    expect(await h.health.findByKey('BRL_FAKE')).not.toBeNull();
  });
});
