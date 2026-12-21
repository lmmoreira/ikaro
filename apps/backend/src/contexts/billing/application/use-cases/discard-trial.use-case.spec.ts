import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { createCancelHarness } from '../../../../test/infrastructure/billing-cancel-harness';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import {
  DiscardNotAllowedError,
  PurgeInProgressError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import type { Subscription } from '../../domain/subscription.aggregate';

const CORRELATION = 'corr-discard';
const HOUR_MS = 60 * 60 * 1000;

const trial = (): Subscription => new SubscriptionBuilder().withStatus('TRIALING').build();
// The harness platform names a seeded tenant `tenant-<last six of its id>`.
const slugOf = (subscription: Subscription): string => `tenant-${subscription.tenantId.slice(-6)}`;

describe('DiscardTrialUseCase (UC-141)', () => {
  let h: ReturnType<typeof createCancelHarness>;

  const discard = (subscription: Subscription, confirmSlug = slugOf(subscription)) =>
    h.discard.execute({ tenantId: subscription.tenantId, correlationId: CORRELATION, confirmSlug });
  const stored = async (subscription: Subscription) =>
    (await h.subscriptions.findByTenantId(subscription.tenantId))!;
  const published = () => h.outbox.published.map((envelope) => envelope.eventName);

  beforeEach(() => {
    h = createCancelHarness();
  });

  it('suspends_a_trial_with_SELF_DISCARD_answers_suspended_at_plus_24h_and_publishes_one_SubscriptionSuspended', async () => {
    const subscription = trial();
    await h.seedTenant(subscription);

    const result = await discard(subscription);

    const after = await stored(subscription);
    expect(after.status).toBe('SUSPENDED');
    expect(after.suspensionReason).toBe('SELF_DISCARD');
    expect(after.suspendedAt).toEqual(h.clock.now());
    expect(result).toEqual({
      purgeAt: new Date(h.clock.now().getTime() + 24 * HOUR_MS).toISOString(),
    });
    expect(published()).toEqual(['SubscriptionSuspended']);
    expect(after.purgeRequestedAt).toBeNull();
  });

  it('keeps_the_original_suspended_at_for_a_never_paid_tenant_already_suspended_for_non_payment', async () => {
    const suspendedAt = new Date(h.clock.now().getTime() - 60 * HOUR_MS);
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', suspendedAt)
      .build();
    await h.seedTenant(subscription);

    const result = await discard(subscription);

    expect((await stored(subscription)).suspendedAt).toEqual(suspendedAt);
    expect((await stored(subscription)).suspensionReason).toBe('SELF_DISCARD');
    expect(result.purgeAt).toBe(new Date(suspendedAt.getTime() + 24 * HOUR_MS).toISOString());
  });

  it('a_second_discard_answers_the_same_purgeAt_and_publishes_nothing_more', async () => {
    const subscription = trial();
    await h.seedTenant(subscription);
    const first = await discard(subscription);
    h.clock.advanceMs(5 * HOUR_MS);

    const second = await discard(subscription);

    expect(second).toEqual(first);
    expect(published()).toEqual(['SubscriptionSuspended']);
  });

  describe('refusals change nothing', () => {
    it.each([
      ['the purge flag', false, true],
      ['the automatic purge flag', true, false],
    ])(
      'is_DISCARD_NOT_ALLOWED_when_%s_is_off_even_with_the_right_slug',
      async (_n, purge, automatic) => {
        const subscription = trial();
        await h.seedTenant(subscription);
        h.purgeFlag.set(purge, automatic);

        await expect(discard(subscription)).rejects.toBeInstanceOf(DiscardNotAllowedError);

        expect((await stored(subscription)).status).toBe('TRIALING');
        expect(published()).toEqual([]);
      },
    );

    it('is_a_slug_mismatch_before_any_state_is_read_or_written', async () => {
      const subscription = trial();
      await h.seedTenant(subscription);
      const lock = jest.spyOn(h.subscriptions, 'findByTenantIdForUpdate');

      await expect(discard(subscription, 'someone-else')).rejects.toBeInstanceOf(
        SlugConfirmationMismatchError,
      );

      expect(lock).not.toHaveBeenCalled();
      expect((await stored(subscription)).status).toBe('TRIALING');
    });

    it('refuses_an_ever_paid_an_exempt_and_an_operator_suspended_tenant', async () => {
      const paid = new SubscriptionBuilder().withStatus('TRIALING').withHasEverPaid(true).build();
      const exempt = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
      const operator = new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date(h.clock.now().getTime() - HOUR_MS))
        .build();
      for (const subscription of [paid, exempt, operator]) {
        await h.seedTenant(subscription);
        await expect(discard(subscription)).rejects.toBeInstanceOf(DiscardNotAllowedError);
      }
      expect(published()).toEqual([]);
    });

    it('is_PURGE_IN_PROGRESS_when_a_purge_was_already_requested', async () => {
      const subscription = new SubscriptionBuilder()
        .withSuspension('SELF_DISCARD', new Date(h.clock.now().getTime() - 30 * HOUR_MS))
        .withPurgeRequestedAt(new Date(h.clock.now().getTime() - HOUR_MS))
        .build();
      await h.seedTenant(subscription);

      await expect(discard(subscription)).rejects.toBeInstanceOf(PurgeInProgressError);
    });

    it('is_not_found_for_a_tenant_with_no_subscription_row', async () => {
      const subscription = trial();
      h.platform.seed({
        tenantId: subscription.tenantId,
        slug: slugOf(subscription),
        countryCode: 'BR',
        timezone: 'America/Sao_Paulo',
        createdAt: h.clock.now(),
      });

      await expect(discard(subscription)).rejects.toBeInstanceOf(BillingTenantNotFoundError);
    });
  });

  it('a_discarded_tenant_that_then_pays_is_reactivated_and_is_no_longer_discard_eligible_for_purge', async () => {
    const subscription = trial();
    await h.seedTenant(subscription);
    await discard(subscription);
    const locked = (await h.subscriptions.findByTenantIdForUpdate(subscription.tenantId))!;

    locked.reactivateOnPayment(h.clock.now(), h.clock.now(), 'corr-pay', null);

    expect(locked.status).not.toBe('SUSPENDED');
    expect(locked.hasEverPaid).toBe(true);
    expect(() =>
      locked.assertPurgeAdmissible('SELF_SERVICE_DISCARD', h.clock.now(), false),
    ).toThrow();
  });
});
