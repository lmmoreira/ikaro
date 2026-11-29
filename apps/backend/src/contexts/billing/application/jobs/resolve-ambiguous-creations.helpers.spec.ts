import { AppLogger } from '../../../../shared/observability/app-logger';
import { ChargeBuilder, SubscriptionBuilder } from '../../../../test/builders/billing';
import {
  createSweepHarness,
  SWEEP_NOW,
} from '../../../../test/infrastructure/billing-sweep-harness';
import {
  AMBIGUOUS_CREATION_GRACE_MINUTES,
  AMBIGUOUS_CREATION_RUN_BUDGET_MS,
  PROVIDER_CREATION_LEASE_MINUTES,
} from '../../domain/billing-constants';

const MINUTE = 60_000;
const AFTER_LEASE = PROVIDER_CREATION_LEASE_MINUTES + 1;
const TRUSTED = PROVIDER_CREATION_LEASE_MINUTES + AMBIGUOUS_CREATION_GRACE_MINUTES;

describe('ResolveAmbiguousCreationsStep (UC-140, TD64)', () => {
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

  const run = () => h.resolveAmbiguous.execute({ now: SWEEP_NOW, correlationId: 'corr-step' });

  const seed = async (
    minutesAgo: number | null,
    configure: (b: ChargeBuilder) => ChargeBuilder = (b) => b,
  ) => {
    const charge = configure(
      new ChargeBuilder()
        .withTenantId(tenantId)
        .withSubscriptionId(subscriptionId)
        .withStatus('CANCELED')
        .withCreationAttempts(
          minutesAgo === null ? 0 : 1,
          minutesAgo === null ? null : new Date(SWEEP_NOW.getTime() - minutesAgo * MINUTE),
        ),
    ).build();
    await h.charges.save(charge);
    return charge;
  };

  it('settles an ambiguous charge whose lease is over and counts it', async () => {
    await seed(TRUSTED);

    await expect(run()).resolves.toMatchObject({
      scanned: 1,
      abandoned: 1,
      failed: 0,
      truncated: false,
    });
  });

  describe('a charge it must leave alone is never selected', () => {
    it.each([
      ['a cancelled charge with no recorded attempt', () => seed(null)],
      ['a cancelled charge whose attempt is still inside the lease', () => seed(1)],
      [
        'a cancelled charge that has a provider id',
        () => seed(AFTER_LEASE, (b) => b.withProviderReady('ASAAS', 'pay_known')),
      ],
      [
        'an open charge with an old attempt',
        () => seed(AFTER_LEASE, (b) => b.withStatus('PENDING')),
      ],
      [
        'a charge already marked FAILED',
        () => seed(AFTER_LEASE, (b) => b.withProviderCreationStatus('FAILED')),
      ],
    ])('%s', async (_name, arrange) => {
      await arrange();
      const lookup = jest.spyOn(h.provider, 'findChargeByReference');

      await expect(run()).resolves.toMatchObject({ scanned: 0 });

      expect(lookup).not.toHaveBeenCalled();
    });
  });

  it('keeps a waiting charge selected for the next run', async () => {
    await seed(AFTER_LEASE);

    await expect(run()).resolves.toMatchObject({ scanned: 1, waiting: 1 });
    await expect(run()).resolves.toMatchObject({ scanned: 1, waiting: 1 });
  });

  it('one charge that throws does not stop the others, and its failure is returned', async () => {
    await seed(TRUSTED);
    await seed(TRUSTED + 1);
    const resolve = jest.spyOn(h.ambiguousResolver, 'resolve');
    resolve.mockRejectedValueOnce(new Error('db down'));
    const error = jest.spyOn(AppLogger.prototype, 'error');

    const result = await run();

    expect(result).toMatchObject({ scanned: 2, failed: 1, abandoned: 1 });
    expect(result.failures).toEqual([new Error('db down')]);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith(
      'billing_ambiguous_creation_resolve_failed',
      undefined,
      expect.objectContaining({ tenantId }),
    );
  });

  it('stops starting lookups past its time budget and leaves the rest for the next run', async () => {
    await seed(TRUSTED);
    await seed(TRUSTED + 1);
    await seed(TRUSTED + 2);
    const resolve = jest.spyOn(h.ambiguousResolver, 'resolve').mockImplementation(async () => {
      h.clock.advanceMs(AMBIGUOUS_CREATION_RUN_BUDGET_MS + 1);
      return 'LEFT';
    });

    const result = await run();

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ scanned: 3, left: 1, truncated: true });
  });

  it('does not report a run that used exactly its budget on the last charge as truncated', async () => {
    await seed(TRUSTED);
    jest.spyOn(h.ambiguousResolver, 'resolve').mockImplementation(async () => {
      h.clock.advanceMs(AMBIGUOUS_CREATION_RUN_BUDGET_MS + 1);
      return 'RESOLVED';
    });

    await expect(run()).resolves.toMatchObject({ resolved: 1, truncated: false });
  });
});
