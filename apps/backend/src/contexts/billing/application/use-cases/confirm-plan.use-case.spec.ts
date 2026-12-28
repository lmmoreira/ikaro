import type { FeatureKey } from '@ikaro/validation';
import {
  BillingAccountBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import { createPlanHarness } from '../../../../test/infrastructure/billing-plan-harness';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  BillingAddressRequiredError,
  BillingTenantNotFoundError,
  PlanAlreadyConfirmedError,
  PlanChangeNotAllowedError,
} from '../../domain/errors/billing-domain.error';
import type { Subscription } from '../../domain/subscription.aggregate';

// The sweep harness clock is 2026-03-10 12:00 São Paulo. A trial ending on 2026-03-18 is inside
// the 10-day issue lead; one ending on 2026-04-20 is not.
const INSIDE_LEAD = new Date('2026-03-18T03:00:00Z');
const OUTSIDE_LEAD = new Date('2026-04-20T03:00:00Z');

function trial(endsAt: Date, nextDueDate: string): Subscription {
  return new SubscriptionBuilder()
    .withStatus('TRIALING')
    .withTrialEndsAt(endsAt)
    .withNextDueDate(nextDueDate)
    .withItems(
      (['HOTSITE', 'BOOKING'] as FeatureKey[]).map((key) =>
        new SubscriptionItemBuilder().withFeatureKey(key).withStartsAt(endsAt).build(),
      ),
    )
    .build();
}

describe('ConfirmPlanUseCase (UC-136 A13, UC-130)', () => {
  let h: ReturnType<typeof createPlanHarness>;
  const confirm = (subscription: Subscription) =>
    h.confirmPlan.execute({ tenantId: subscription.tenantId, correlationId: 'corr-confirm' });

  beforeEach(() => {
    h = createPlanHarness();
  });

  it('sets plan_confirmed_at, publishes no PlanChanged and issues nothing outside the 10-day lead', async () => {
    const subscription = trial(OUTSIDE_LEAD, '2026-04-20');
    await h.seedTenant(subscription);

    const result = await confirm(subscription);

    expect(result.planConfirmedAt).toBe(h.clock.now().toISOString());
    const stored = (await h.subscriptions.findByTenantId(subscription.tenantId))!;
    expect(stored.planConfirmedAt).toEqual(h.clock.now());
    expect(await h.charges.findOpenByTenant(subscription.tenantId)).toEqual([]);
    expect(h.outbox.published.map((e) => e.eventName)).not.toContain('PlanChanged');
  });

  it('issues the first invoice after commit when the trial end is inside the lead', async () => {
    const subscription = trial(INSIDE_LEAD, '2026-03-18');
    await h.seedTenant(subscription);

    await confirm(subscription);

    const open = await h.charges.findOpenByTenant(subscription.tenantId);
    expect(open).toHaveLength(1);
    expect(open[0].kind).toBe('PERIOD');
    expect(open[0].periodStart?.value).toBe('2026-03-18');
  });

  it('confirms only the caller’s own tenant: another tenant’s id finds no subscription and touches nothing of the first', async () => {
    const mine = trial(INSIDE_LEAD, '2026-03-18');
    await h.seedTenant(mine);

    await expect(
      h.confirmPlan.execute({ tenantId: uuidv7(), correlationId: 'corr-other' }),
    ).rejects.toBeInstanceOf(BillingTenantNotFoundError);

    const stored = (await h.subscriptions.findByTenantId(mine.tenantId))!;
    expect(stored.planConfirmedAt).toBeNull();
    expect(await h.charges.findOpenByTenant(mine.tenantId)).toEqual([]);
  });

  it('refuses a second confirm, a non-trial and an incomplete billing identity', async () => {
    const confirmed = trial(OUTSIDE_LEAD, '2026-04-20');
    await h.seedTenant(confirmed);
    await confirm(confirmed);
    await expect(confirm(confirmed)).rejects.toBeInstanceOf(PlanAlreadyConfirmedError);

    const activeSubscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await h.seedTenant(activeSubscription);
    await expect(confirm(activeSubscription)).rejects.toBeInstanceOf(PlanChangeNotAllowedError);

    const unbillable = trial(OUTSIDE_LEAD, '2026-04-20');
    await h.seedTenant(unbillable, { billable: false });
    await expect(confirm(unbillable)).rejects.toBeInstanceOf(BillingAddressRequiredError);
    // Nothing was saved: no first invoice and no event (the in-memory store shares the instance, so
    // the rolled-back in-memory flag is not what proves it).
    expect(await h.charges.findOpenByTenant(unbillable.tenantId)).toEqual([]);
    expect(h.outbox.published).toEqual([]);

    // M28-S02: a US account with a tax id and an address but no billing email is just as unbillable.
    const withoutEmail = trial(OUTSIDE_LEAD, '2026-04-20');
    await h.seedTenant(withoutEmail);
    h.accounts.saved.length = 0;
    await h.accounts.save(
      new BillingAccountBuilder()
        .withTenantId(withoutEmail.tenantId)
        .asBillableUnitedStates()
        .build(),
    );
    await expect(confirm(withoutEmail)).rejects.toBeInstanceOf(BillingAddressRequiredError);
    expect(await h.charges.findOpenByTenant(withoutEmail.tenantId)).toEqual([]);
  });
});
