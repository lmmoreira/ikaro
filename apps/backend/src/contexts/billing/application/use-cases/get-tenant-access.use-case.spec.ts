import { FEATURE_KEYS } from '@ikaro/validation';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { utcDateToLocalDate } from '../../../../shared/utils/calendar-date';
import { SubscriptionBuilder, SubscriptionItemBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import { GetTenantAccessUseCase, PROVISIONING_GRACE_MINUTES } from './get-tenant-access.use-case';

// Relative to the real clock, like SubscriptionItemBuilder's default start (a day before Date.now()):
// a hardcoded instant puts that start in the spec clock's future as soon as real time passes it.
const NOW = new Date();
const MINUTE_MS = 60_000;

describe('GetTenantAccessUseCase', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let platform: InMemoryBillingPlatformPort;
  let clock: AdvanceableClock;
  let useCase: GetTenantAccessUseCase;

  beforeEach(() => {
    subscriptions = new InMemorySubscriptionRepository();
    platform = new InMemoryBillingPlatformPort();
    clock = new AdvanceableClock(NOW);
    useCase = new GetTenantAccessUseCase(subscriptions, platform, clock);
  });

  const seedTenantAged = (tenantId: string, minutesOld: number): void => {
    platform.seed({
      tenantId,
      slug: 'lavacar',
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt: new Date(NOW.getTime() - minutesOld * MINUTE_MS),
      isActive: true,
    });
  };

  describe('a tenant with a subscription', () => {
    it('is operational with every feature while TRIALING', async () => {
      const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access.status).toBe('TRIALING');
      expect(access.operational).toBe(true);
      expect(access.features.map((feature) => feature.key).sort()).toEqual(
        [...FEATURE_KEYS].sort(),
      );
      expect(access.features.find((feature) => feature.key === 'CHATBOT')?.tier).toBe('BASIC');
    });

    it('is not operational and has no features when SUSPENDED, and carries the reason', async () => {
      const subscription = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 1000))
        .withItems([new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build()])
        .build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access).toEqual({
        status: 'SUSPENDED',
        suspensionReason: 'NON_PAYMENT',
        operational: false,
        features: [],
      });
    });

    it('is operational with exactly its active items when exempt (ACTIVE)', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withExempt(true)
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build(),
          new SubscriptionItemBuilder().withFeatureKey('BOOKING').build(),
        ])
        .build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access.operational).toBe(true);
      expect(access.features.map((feature) => feature.key).sort()).toEqual(['BOOKING', 'HOTSITE']);
    });

    it('stays operational while PAST_DUE', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('PAST_DUE')
        .withItems([new SubscriptionItemBuilder().withFeatureKey('HOTSITE').build()])
        .build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access.status).toBe('PAST_DUE');
      expect(access.operational).toBe(true);
    });

    it('reads the items active at the clock time, not at the moment the subscription was built', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withItems([
          new SubscriptionItemBuilder()
            .withFeatureKey('HOTSITE')
            .withStartsAt(new Date(NOW.getTime() - 10 * MINUTE_MS))
            .withEndsAt(new Date(NOW.getTime() + 5 * MINUTE_MS))
            .build(),
        ])
        .build();
      await subscriptions.save(subscription);

      const before = await useCase.execute({ tenantId: subscription.tenantId });
      clock.advanceMs(6 * MINUTE_MS);
      const after = await useCase.execute({ tenantId: subscription.tenantId });

      expect(before.features).toHaveLength(1);
      expect(after.features).toHaveLength(0);
    });

    it('never marks a real answer as provisional or degraded', async () => {
      const subscription = new SubscriptionBuilder().build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access).not.toHaveProperty('provisional');
      expect(access).not.toHaveProperty('degraded');
    });

    describe('the BOOKING cap (M26-S18b)', () => {
      const DAY_MS = 24 * 60 * MINUTE_MS;
      const TIMEZONE = 'America/Sao_Paulo';
      const startedAgo = new Date(NOW.getTime() - 10 * MINUTE_MS);
      const bookingItem = (endsAt: Date | null) =>
        new SubscriptionItemBuilder()
          .withFeatureKey('BOOKING')
          .withStartsAt(startedAgo)
          .withEndsAt(endsAt)
          .build();

      it('carries bookableUntil, in the subscription timezone, for an ACTIVE subscription with a pending BOOKING removal', async () => {
        const endsAt = new Date(NOW.getTime() + 5 * DAY_MS);
        const subscription = new SubscriptionBuilder()
          .withStatus('ACTIVE')
          .withTimezone(TIMEZONE)
          .withItems([bookingItem(endsAt)])
          .build();
        await subscriptions.save(subscription);

        const access = await useCase.execute({ tenantId: subscription.tenantId });

        expect(access.bookableUntil).toBe(utcDateToLocalDate(endsAt, TIMEZONE));
        expect(access.features.map((feature) => feature.key)).toEqual(['BOOKING']);
      });

      it('carries bookableUntil for a TRIALING subscription whose paid items omit BOOKING', async () => {
        const trialEndsAt = new Date(NOW.getTime() + 3 * DAY_MS);
        const subscription = new SubscriptionBuilder()
          .withStatus('TRIALING')
          .withTimezone(TIMEZONE)
          .withTrialEndsAt(trialEndsAt)
          .withItems([
            new SubscriptionItemBuilder()
              .withFeatureKey('HOTSITE')
              .withStartsAt(trialEndsAt)
              .withEndsAt(null)
              .build(),
          ])
          .build();
        await subscriptions.save(subscription);

        const access = await useCase.execute({ tenantId: subscription.tenantId });

        expect(access.bookableUntil).toBe(utcDateToLocalDate(trialEndsAt, TIMEZONE));
        // The trial still grants every feature, BOOKING included.
        expect(access.features.some((feature) => feature.key === 'BOOKING')).toBe(true);
      });

      it('has no bookableUntil key for an ACTIVE subscription whose BOOKING item is open-ended', async () => {
        const subscription = new SubscriptionBuilder()
          .withStatus('ACTIVE')
          .withItems([bookingItem(null)])
          .build();
        await subscriptions.save(subscription);

        const access = await useCase.execute({ tenantId: subscription.tenantId });

        expect(access).not.toHaveProperty('bookableUntil');
      });

      it('has no bookableUntil key when a successor item keeps BOOKING from the same instant', async () => {
        const handover = new Date(NOW.getTime() + 5 * DAY_MS);
        const subscription = new SubscriptionBuilder()
          .withStatus('ACTIVE')
          .withItems([
            bookingItem(handover),
            new SubscriptionItemBuilder()
              .withFeatureKey('BOOKING')
              .withStartsAt(handover)
              .withEndsAt(null)
              .build(),
          ])
          .build();
        await subscriptions.save(subscription);

        const access = await useCase.execute({ tenantId: subscription.tenantId });

        expect(access).not.toHaveProperty('bookableUntil');
      });

      it('has no bookableUntil key for a TRIALING subscription whose paid items keep BOOKING', async () => {
        const trialEndsAt = new Date(NOW.getTime() + 3 * DAY_MS);
        const subscription = new SubscriptionBuilder()
          .withStatus('TRIALING')
          .withTrialEndsAt(trialEndsAt)
          .withItems([
            new SubscriptionItemBuilder()
              .withFeatureKey('BOOKING')
              .withStartsAt(trialEndsAt)
              .withEndsAt(null)
              .build(),
          ])
          .build();
        await subscriptions.save(subscription);

        const access = await useCase.execute({ tenantId: subscription.tenantId });

        expect(access).not.toHaveProperty('bookableUntil');
      });

      it('has no bookableUntil key for a SUSPENDED subscription, whatever its items say', async () => {
        const subscription = new SubscriptionBuilder()
          .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 1000))
          .withItems([bookingItem(new Date(NOW.getTime() + 5 * DAY_MS))])
          .build();
        await subscriptions.save(subscription);

        const access = await useCase.execute({ tenantId: subscription.tenantId });

        expect(access.status).toBe('SUSPENDED');
        expect(access).not.toHaveProperty('bookableUntil');
      });

      it('keeps carrying the boundary once the item has ended: a write that passed the gate just before it is still refused', async () => {
        const endsAt = new Date(NOW.getTime() + 5 * MINUTE_MS);
        const subscription = new SubscriptionBuilder()
          .withStatus('ACTIVE')
          .withItems([bookingItem(endsAt)])
          .build();
        await subscriptions.save(subscription);

        const before = await useCase.execute({ tenantId: subscription.tenantId });
        clock.advanceMs(6 * MINUTE_MS);
        const after = await useCase.execute({ tenantId: subscription.tenantId });

        expect(before).toHaveProperty('bookableUntil');
        expect(after.bookableUntil).toBe(before.bookableUntil);
      });
    });
  });

  describe('a tenant with a purge requested (M27-S03, UC-134 A1)', () => {
    const DENIED = {
      status: 'SUSPENDED',
      suspensionReason: null,
      operational: false,
      features: [],
      purging: true,
    };
    const purgeAt = new Date(NOW.getTime() - 60 * MINUTE_MS);

    it.each([
      ['TRIALING', (b: SubscriptionBuilder) => b.withStatus('TRIALING')],
      ['ACTIVE', (b: SubscriptionBuilder) => b.withStatus('ACTIVE')],
      ['PAST_DUE', (b: SubscriptionBuilder) => b.withStatus('PAST_DUE')],
      ['ACTIVE and exempt', (b: SubscriptionBuilder) => b.withStatus('ACTIVE').withExempt(true)],
      [
        'SUSPENDED for NON_PAYMENT',
        (b: SubscriptionBuilder) => b.withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 1000)),
      ],
    ])('purge_requested_returns_denied_shape_with_purging: %s', async (_label, shape) => {
      const subscription = shape(new SubscriptionBuilder()).withPurgeRequestedAt(purgeAt).build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access).toEqual(DENIED);
    });

    it('carries no bookable cap and no feature, even with a running BOOKING item', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withItems([
          new SubscriptionItemBuilder()
            .withFeatureKey('BOOKING')
            .withStartsAt(new Date(NOW.getTime() - 10 * MINUTE_MS))
            .withEndsAt(new Date(NOW.getTime() + 24 * 60 * MINUTE_MS))
            .build(),
        ])
        .withPurgeRequestedAt(purgeAt)
        .build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access).toEqual(DENIED);
      expect(access).not.toHaveProperty('bookableUntil');
    });

    it('purging_lookup_never_throws: answers purging without any platform lookup, even when the tenant root is gone', async () => {
      // `platform` knows no tenant: a lookup of it would throw BillingTenantNotFoundError.
      const subscription = new SubscriptionBuilder().withPurgeRequestedAt(purgeAt).build();
      await subscriptions.save(subscription);
      const lookup = jest.spyOn(platform, 'getTenantInfo');

      await expect(useCase.execute({ tenantId: subscription.tenantId })).resolves.toEqual(DENIED);
      expect(lookup).not.toHaveBeenCalled();
    });

    it("never denies another tenant: tenant A's purge leaves tenant B's answer untouched", async () => {
      const purged = new SubscriptionBuilder().withPurgeRequestedAt(purgeAt).build();
      const other = new SubscriptionBuilder().withStatus('TRIALING').build();
      await subscriptions.save(purged);
      await subscriptions.save(other);

      const access = await useCase.execute({ tenantId: other.tenantId });

      expect(access.operational).toBe(true);
      expect(access).not.toHaveProperty('purging');
    });
  });

  describe('a subscription with no purge requested answers exactly as before (M27-S03 non-regression)', () => {
    const itemEnding = (key: 'HOTSITE' | 'BOOKING', endsAt: Date | null) =>
      new SubscriptionItemBuilder()
        .withFeatureKey(key)
        .withStartsAt(new Date(NOW.getTime() - 10 * MINUTE_MS))
        .withEndsAt(endsAt)
        .build();

    it.each([
      [
        'TRIALING',
        new SubscriptionBuilder().withStatus('TRIALING'),
        { status: 'TRIALING', suspensionReason: null, operational: true },
      ],
      [
        'ACTIVE with an item',
        new SubscriptionBuilder().withStatus('ACTIVE').withItems([itemEnding('HOTSITE', null)]),
        {
          status: 'ACTIVE',
          suspensionReason: null,
          operational: true,
          features: [{ key: 'HOTSITE', tier: 'STANDARD' }],
        },
      ],
      [
        'PAST_DUE with an item',
        new SubscriptionBuilder().withStatus('PAST_DUE').withItems([itemEnding('HOTSITE', null)]),
        {
          status: 'PAST_DUE',
          suspensionReason: null,
          operational: true,
          features: [{ key: 'HOTSITE', tier: 'STANDARD' }],
        },
      ],
      [
        'exempt ACTIVE with an item',
        new SubscriptionBuilder()
          .withStatus('ACTIVE')
          .withExempt(true)
          .withItems([itemEnding('HOTSITE', null)]),
        {
          status: 'ACTIVE',
          suspensionReason: null,
          operational: true,
          features: [{ key: 'HOTSITE', tier: 'STANDARD' }],
        },
      ],
      [
        'SUSPENDED',
        new SubscriptionBuilder().withSuspension('CANCELED', new Date(NOW.getTime() - 1000)),
        { status: 'SUSPENDED', suspensionReason: 'CANCELED', operational: false, features: [] },
      ],
    ])('%s (no purge, golden)', async (_label, builder, expected) => {
      const subscription = builder.withPurgeRequestedAt(null).build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access).toMatchObject(expected);
      expect(access).not.toHaveProperty('purging');
    });

    it('keeps a pending BOOKING removal cap (null_column_output_identical_to_today)', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withItems([itemEnding('BOOKING', new Date(NOW.getTime() + 24 * 60 * MINUTE_MS))])
        .withPurgeRequestedAt(null)
        .build();
      await subscriptions.save(subscription);

      const access = await useCase.execute({ tenantId: subscription.tenantId });

      expect(access.bookableUntil).toEqual(
        utcDateToLocalDate(new Date(NOW.getTime() + 24 * 60 * MINUTE_MS), 'America/Sao_Paulo'),
      );
      expect(access).not.toHaveProperty('purging');
    });
  });

  describe('a successfully read missing subscription (UC-120 A1)', () => {
    it('allows a tenant 14 minutes old as a pending trial, with the provisional TRIALING-shaped answer', async () => {
      const tenantId = uuidv7();
      seedTenantAged(tenantId, PROVISIONING_GRACE_MINUTES - 1);

      const access = await useCase.execute({ tenantId });

      expect(access.operational).toBe(true);
      expect(access.status).toBe('TRIALING');
      expect(access.suspensionReason).toBeNull();
      expect(access.provisional).toBe(true);
      expect(access.features.map((feature) => feature.key).sort()).toEqual(
        [...FEATURE_KEYS].sort(),
      );
      expect(access.features.find((feature) => feature.key === 'CHATBOT')?.tier).toBe('BASIC');
      expect(access).not.toHaveProperty('degraded');
    });

    it('denies a tenant 16 minutes old', async () => {
      const tenantId = uuidv7();
      seedTenantAged(tenantId, PROVISIONING_GRACE_MINUTES + 1);

      const access = await useCase.execute({ tenantId });

      expect(access.operational).toBe(false);
      expect(access.features).toEqual([]);
      expect(access).not.toHaveProperty('provisional');
      expect(access).not.toHaveProperty('degraded');
    });

    it('denies exactly at the end of the window', async () => {
      const tenantId = uuidv7();
      seedTenantAged(tenantId, PROVISIONING_GRACE_MINUTES);

      await expect(useCase.execute({ tenantId })).resolves.toMatchObject({ operational: false });
    });

    it("does not return another tenant's suspension for a tenant without a subscription", async () => {
      const tenantA = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 1000))
        .build();
      await subscriptions.save(tenantA);
      const tenantB = uuidv7();
      seedTenantAged(tenantB, PROVISIONING_GRACE_MINUTES + 1);

      const access = await useCase.execute({ tenantId: tenantB });

      expect(access.suspensionReason).toBeNull();
      expect(access.operational).toBe(false);
    });

    it('throws a typed not-found, never fails open, for a tenant that does not exist', async () => {
      await expect(useCase.execute({ tenantId: uuidv7() })).rejects.toBeInstanceOf(
        BillingTenantNotFoundError,
      );
    });
  });

  describe('a transient lookup error', () => {
    it('fails open when the subscription read fails, marked degraded', async () => {
      subscriptions.failNextFind(new Error('connection reset'));

      const access = await useCase.execute({ tenantId: uuidv7() });

      expect(access.operational).toBe(true);
      expect(access.status).toBe('ACTIVE');
      expect(access.degraded).toBe(true);
      expect(access.suspensionReason).toBeNull();
      expect(access.features.map((feature) => feature.key).sort()).toEqual(
        [...FEATURE_KEYS].sort(),
      );
      expect(access.features.find((feature) => feature.key === 'CHATBOT')?.tier).toBe('BASIC');
      expect(access).not.toHaveProperty('provisional');
    });

    it('fails open when the tenant-info read fails (a missing subscription, then a lookup error)', async () => {
      platform.failNext(new Error('platform timeout'));

      const access = await useCase.execute({ tenantId: uuidv7() });

      expect(access.operational).toBe(true);
      expect(access.degraded).toBe(true);
    });
  });
});
