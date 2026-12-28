import type { FeatureKey } from '@ikaro/validation';
import { localDateEndUTC } from '../../../../shared/utils/calendar-date';
import {
  BillingAccountBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import { createPlanHarness } from '../../../../test/infrastructure/billing-plan-harness';
import {
  BillingAddressRequiredError,
  FeatureDependencyUnmetError,
  FeatureHasDependentsError,
  FeatureInUseError,
  NoPriceForCountryError,
  PlanChangeNotAllowedError,
  PlanEmptyError,
} from '../../domain/errors/billing-domain.error';
import type { FeatureTier } from '../../domain/feature-price.aggregate';
import type { SelectionEntry } from '../../domain/plan-selection';
import type { Subscription } from '../../domain/subscription.aggregate';

const ZONE = 'America/Sao_Paulo';
const LONG_AGO = new Date('2026-01-01T03:00:00Z');
// The sweep harness clock is 2026-03-10 12:00 local; the paid period ends on 2026-03-31, so the
// next unpaid period starts on 2026-04-01.
const PERIOD_END = localDateEndUTC('2026-03-31', ZONE);
const EFFECTIVE = '2026-04-01';
const CORRELATION = 'corr-save-plan';

const entry = (featureKey: FeatureKey, tier: FeatureTier = 'STANDARD'): SelectionEntry => ({
  featureKey,
  tier,
});
const row = (featureKey: FeatureKey) =>
  new SubscriptionItemBuilder().withFeatureKey(featureKey).withStartsAt(LONG_AGO).build();

function active(keys: FeatureKey[] = ['HOTSITE', 'BOOKING', 'LOYALTY']): Subscription {
  return new SubscriptionBuilder()
    .withStatus('ACTIVE')
    .withTrialEndsAt(null)
    .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), PERIOD_END)
    .withNextDueDate('2026-04-01')
    .withItems(keys.map(row))
    .build();
}

describe('SavePlanUseCase (UC-136)', () => {
  let h: ReturnType<typeof createPlanHarness>;

  const save = (subscription: Subscription, items: SelectionEntry[]) =>
    h.savePlan.execute({
      tenantId: subscription.tenantId,
      items,
      actorId: 'manager-1',
      correlationId: CORRELATION,
    });
  const published = () => h.outbox.published.map((envelope) => envelope.eventName);

  beforeEach(() => {
    h = createPlanHarness();
  });

  describe('refusals, in the documented order', () => {
    it.each([
      ['PAST_DUE', () => new SubscriptionBuilder().withStatus('PAST_DUE').withTrialEndsAt(null)],
      ['an exempt subscription', () => new SubscriptionBuilder().withExempt(true)],
      [
        'an operator suspension',
        () =>
          new SubscriptionBuilder()
            .withStatus('SUSPENDED')
            .withSuspension('OPERATOR', new Date('2026-03-01T00:00:00Z')),
      ],
      [
        'a scheduled cancel',
        () => new SubscriptionBuilder().withStatus('ACTIVE').withCancelAt(PERIOD_END),
      ],
    ])('refuses %s with PlanChangeNotAllowedError before anything else', async (_label, build) => {
      const subscription = build()
        .withItems([row('HOTSITE')])
        .build();
      await h.seedTenant(subscription, { billable: false });

      await expect(save(subscription, [])).rejects.toBeInstanceOf(PlanChangeNotAllowedError);
    });

    it('refuses an unmet dependency, an empty plan and a missing address, in that order', async () => {
      const subscription = active();
      await h.seedTenant(subscription, { billable: false });

      await expect(save(subscription, [entry('HOTSITE'), entry('LOYALTY')])).rejects.toBeInstanceOf(
        FeatureHasDependentsError,
      );
      const withoutBooking = active(['HOTSITE']);
      await h.seedTenant(withoutBooking, { billable: false });
      await expect(
        save(withoutBooking, [entry('HOTSITE'), entry('LOYALTY')]),
      ).rejects.toBeInstanceOf(FeatureDependencyUnmetError);
      await expect(save(subscription, [])).rejects.toBeInstanceOf(PlanEmptyError);
      await expect(save(subscription, [entry('HOTSITE')])).rejects.toBeInstanceOf(
        BillingAddressRequiredError,
      );
      expect(published()).toEqual([]);
    });

    it('refuses a US account with an address but no billing email with the same address error (M28-S02)', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      h.accounts.saved.length = 0;
      await h.accounts.save(
        new BillingAccountBuilder()
          .withTenantId(subscription.tenantId)
          .asBillableUnitedStates()
          .build(),
      );

      await expect(save(subscription, [entry('HOTSITE')])).rejects.toBeInstanceOf(
        BillingAddressRequiredError,
      );
      expect(published()).toEqual([]);
    });

    it('refuses a newly picked tier with no price, never a zero', async () => {
      const subscription = active(['HOTSITE']);
      await h.seedTenant(subscription);

      await expect(
        save(subscription, [entry('HOTSITE'), entry('CHATBOT', 'PLUS')]),
      ).rejects.toBeInstanceOf(NoPriceForCountryError);
    });
  });

  describe('an ACTIVE tenant with no next invoice yet', () => {
    it('schedules the removal at the next period, keeps today’s access and raises PlanChanged once', async () => {
      const subscription = active();
      await h.seedTenant(subscription);

      const result = await save(subscription, [entry('HOTSITE'), entry('BOOKING')]);

      expect(result).toMatchObject({
        planConfirmedAt: null,
        effectiveFrom: EFFECTIVE,
        deferredBecauseNextInvoicePaid: false,
        newTotalMinor: 4900 + 3900,
        openCharge: null,
      });
      const stored = (await h.subscriptions.findByTenantId(subscription.tenantId))!;
      expect(
        stored
          .entitledAt(h.clock.now())
          .map((e) => e.featureKey)
          .sort(),
      ).toEqual(['BOOKING', 'HOTSITE', 'LOYALTY']);
      expect(stored.selection.map((e) => e.featureKey).sort()).toEqual(['BOOKING', 'HOTSITE']);
      expect(published()).toEqual(['PlanChanged']);
    });

    it('is idempotent: saving the same selection again writes and publishes nothing more', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      await save(subscription, [entry('HOTSITE'), entry('BOOKING')]);
      h.outbox.published.length = 0;

      await save(subscription, [entry('HOTSITE'), entry('BOOKING')]);

      expect(published()).toEqual([]);
    });
  });

  describe('an ACTIVE tenant whose next invoice is already issued and unpaid', () => {
    it('cancels it and re-issues the same period at the new amount, in one transaction, then makes it payable', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const old = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });

      const result = await save(subscription, [entry('HOTSITE'), entry('BOOKING')]);

      const oldNow = (await h.charges.findById(subscription.tenantId, old.id))!;
      expect(oldNow.status).toBe('CANCELED');
      expect(result.openCharge).toMatchObject({
        amountMinor: 4900 + 3900,
        status: 'PENDING',
        hasPaymentLink: true,
      });
      const replacement = (await h.charges.findById(subscription.tenantId, result.openCharge!.id))!;
      expect(replacement.periodStart?.value).toBe('2026-04-01');
      expect(replacement.periodEnd?.value).toBe('2026-04-30');
      expect(replacement.dueDate.value).toBe(old.dueDate.value);
      expect(oldNow.providerCancelPending).toBe(false);
    });

    it('keeps what the manager paid for when the provider says the old invoice was just paid (A12)', async () => {
      const subscription = active(['HOTSITE']);
      await h.seedTenant(subscription);
      const old = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });
      h.provider.simulatePayment(old.providerChargeId!, 'PIX');

      const result = await save(subscription, [entry('HOTSITE'), entry('BOOKING')]);

      expect(result).toMatchObject({
        effectiveFrom: '2026-05-01',
        deferredBecauseNextInvoicePaid: true,
        openCharge: null,
      });
      expect((await h.charges.findById(subscription.tenantId, old.id))!.status).toBe('PAID');
      const stored = (await h.subscriptions.findByTenantId(subscription.tenantId))!;
      const keysAt = (iso: string) =>
        stored
          .entitledAt(new Date(iso))
          .map((e) => e.featureKey)
          .sort();
      expect(keysAt('2026-04-15T15:00:00Z')).toEqual(['HOTSITE']);
      expect(keysAt('2026-05-02T15:00:00Z')).toEqual(['BOOKING', 'HOTSITE']);
    });

    it('leaves an unpaid invoice alone when its lines already equal the saved selection', async () => {
      const subscription = active(['HOTSITE']);
      await h.seedTenant(subscription);
      const same = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });

      const result = await save(subscription, [entry('HOTSITE')]);

      expect(result.openCharge?.id).toBe(same.id);
      expect(published()).toEqual([]);
    });
  });

  describe('removing BOOKING (UC-136 A11)', () => {
    it('takes the exclusive lock first, then counts, and writes nothing when something blocks', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      h.booking.seedImpact(subscription.tenantId, {
        bookings: 2,
        recurringSchedules: 1,
        blockers: [{ category: 'BOOKING', id: 'b-1', date: '2026-04-20' }],
      });

      await expect(save(subscription, [entry('HOTSITE')])).rejects.toBeInstanceOf(
        FeatureInUseError,
      );

      expect(h.bookableLock.calls).toEqual([
        { mode: 'exclusive', tenantId: subscription.tenantId },
      ]);
      expect(h.booking.calls).toEqual([
        { tenantId: subscription.tenantId, effectiveDate: EFFECTIVE },
      ]);
      expect(published()).toEqual([]);
      const stored = (await h.subscriptions.findByTenantId(subscription.tenantId))!;
      expect(stored.selection.map((e) => e.featureKey)).toContain('BOOKING');
    });

    it('saves when nothing blocks, and takes no lock for a change that keeps BOOKING', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      await save(subscription, [entry('HOTSITE'), entry('BOOKING')]);
      expect(h.bookableLock.calls).toEqual([]);

      await save(subscription, [entry('HOTSITE')]);

      expect(h.bookableLock.calls).toHaveLength(1);
      expect(published()).toEqual(['PlanChanged', 'PlanChanged']);
    });
  });

  describe('a trial', () => {
    it('confirms the plan when the manager saves, and sets plan_confirmed_at once', async () => {
      const trialEnd = new Date('2026-03-30T03:00:00Z');
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(trialEnd)
        .withItems(
          (['HOTSITE', 'BOOKING', 'LOYALTY'] as FeatureKey[]).map((key) =>
            new SubscriptionItemBuilder().withFeatureKey(key).withStartsAt(trialEnd).build(),
          ),
        )
        .build();
      await h.seedTenant(subscription);

      const result = await save(subscription, [entry('HOTSITE'), entry('BOOKING')]);

      expect(result.planConfirmedAt).toBe(h.clock.now().toISOString());
      expect(result.effectiveFrom).toBe('2026-03-30');
      // The trial grants every feature until it ends.
      const stored = (await h.subscriptions.findByTenantId(subscription.tenantId))!;
      expect(stored.entitledAt(h.clock.now())).toHaveLength(5);
    });
  });

  describe('suspended for payment (UC-136 A14)', () => {
    const suspended = (reason: 'NON_PAYMENT' | 'CANCELED') =>
      new SubscriptionBuilder()
        .withStatus('SUSPENDED')
        .withSuspension(reason, new Date('2026-03-05T00:00:00Z'))
        .withTrialEndsAt(null)
        .withItems([row('HOTSITE'), row('BOOKING')])
        .build();

    it('replaces the plan outright and re-issues the open recovery charge at the new amount', async () => {
      const subscription = suspended('NON_PAYMENT');
      await h.seedTenant(subscription);
      const old = await h.seedCharge(subscription, { kind: 'RECOVERY', dueDate: '2026-03-17' });

      const result = await save(subscription, [entry('HOTSITE')]);

      expect(result.effectiveFrom).toBeNull();
      expect((await h.charges.findById(subscription.tenantId, old.id))!.status).toBe('CANCELED');
      expect(result.openCharge).toMatchObject({ amountMinor: 4900, hasPaymentLink: true });
      expect(result.openCharge!.id).not.toBe(old.id);
      const open = await h.charges.findOpenRecoveryBySubscription(
        subscription.tenantId,
        subscription.id,
      );
      expect(open?.id).toBe(result.openCharge!.id);
      // PlanChanged with the save; ChargeIssued once the replacement became payable at the provider.
      expect(published()).toEqual(['PlanChanged', 'ChargeIssued']);
    });

    it('re-issues the recovery charge a reactivate already issued for a cancelled subscription, at the new amount', async () => {
      const subscription = suspended('CANCELED');
      await h.seedTenant(subscription);
      const old = await h.seedCharge(subscription, { kind: 'RECOVERY', dueDate: '2026-03-17' });

      const result = await save(subscription, [entry('HOTSITE')]);

      expect((await h.charges.findById(subscription.tenantId, old.id))!.status).toBe('CANCELED');
      expect(result.openCharge).toMatchObject({ amountMinor: 4900, hasPaymentLink: true });
      expect(result.openCharge!.id).not.toBe(old.id);
    });

    it('touches no charge for a cancelled subscription with none open: reactivate prices the recovery charge later', async () => {
      const subscription = suspended('CANCELED');
      await h.seedTenant(subscription);

      const result = await save(subscription, [entry('HOTSITE')]);

      expect(result).toMatchObject({ effectiveFrom: null, openCharge: null });
      const stored = (await h.subscriptions.findByTenantId(subscription.tenantId))!;
      expect(stored.selection.map((e) => e.featureKey)).toEqual(['HOTSITE']);
    });
  });

  it('never touches another tenant’s subscription or charges', async () => {
    const mine = active();
    const other = active();
    await h.seedTenant(mine);
    await h.seedTenant(other);
    const theirs = await h.seedCharge(other, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
    });

    await save(mine, [entry('HOTSITE')]);

    const stored = (await h.subscriptions.findByTenantId(other.tenantId))!;
    expect(stored.selection).toHaveLength(3);
    expect((await h.charges.findById(other.tenantId, theirs.id))!.status).toBe('PENDING');
  });
});
