import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { SubscriptionBuilder, SubscriptionItemBuilder } from '../../../../test/builders/billing';
import { createPlanHarness } from '../../../../test/infrastructure/billing-plan-harness';
import type { Subscription } from '../../domain/subscription.aggregate';

const EFFECTIVE = CalendarDate.create('2026-04-01');
const LONG_AGO = new Date('2026-01-01T03:00:00Z');

function active(): Subscription {
  return new SubscriptionBuilder()
    .withStatus('ACTIVE')
    .withTrialEndsAt(null)
    .withItems([
      new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(LONG_AGO).build(),
      new SubscriptionItemBuilder().withFeatureKey('BOOKING').withStartsAt(LONG_AGO).build(),
    ])
    .build();
}

describe('PlanChangeChargePlanner', () => {
  let h: ReturnType<typeof createPlanHarness>;

  beforeEach(() => {
    h = createPlanHarness();
  });

  describe('nextPeriod', () => {
    it('reports no period charge and re-issues nothing when none was issued', async () => {
      const subscription = active();
      await h.seedTenant(subscription);

      await expect(h.chargePlanner.nextPeriod(subscription, EFFECTIVE)).resolves.toEqual({
        periodChargeExists: false,
        reissue: null,
      });
    });

    it('cancels the unpaid invoice of the effective period, flags it for the provider and rebuilds it', async () => {
      const subscription = active();
      await h.seedTenant(subscription);
      const old = await h.seedCharge(subscription, {
        period: ['2026-04-01', '2026-04-30'],
        dueDate: '2026-04-01',
      });

      const { reissue, periodChargeExists } = await h.chargePlanner.nextPeriod(
        subscription,
        EFFECTIVE,
      );

      expect(periodChargeExists).toBe(true);
      expect(reissue!.cancelled.id).toBe(old.id);
      expect(reissue!.cancelled.status).toBe('CANCELED');
      expect(reissue!.cancelled.providerCancelPending).toBe(true);
      expect(reissue!.replacement.status).toBe('PENDING');
      expect(reissue!.replacement.periodStart?.value).toBe('2026-04-01');
      expect(reissue!.replacement.amount.amountMinor).toBe(4900 + 3900);
    });

    it('leaves an invoice of a later period, a paid invoice and one that already matches alone', async () => {
      const later = active();
      await h.seedTenant(later);
      await h.seedCharge(later, { period: ['2026-05-01', '2026-05-31'], dueDate: '2026-05-01' });
      await expect(h.chargePlanner.nextPeriod(later, EFFECTIVE)).resolves.toMatchObject({
        reissue: null,
      });

      const matching = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withTrialEndsAt(null)
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(LONG_AGO).build(),
        ])
        .build();
      await h.seedTenant(matching);
      await h.seedCharge(matching, { period: ['2026-04-01', '2026-04-30'], dueDate: '2026-04-01' });
      await expect(h.chargePlanner.nextPeriod(matching, EFFECTIVE)).resolves.toMatchObject({
        periodChargeExists: true,
        reissue: null,
      });
    });
  });

  describe('recovery', () => {
    it('is null when no recovery charge is open', async () => {
      const subscription = active();
      await h.seedTenant(subscription);

      await expect(h.chargePlanner.recovery(subscription, h.clock.now())).resolves.toBeNull();
    });

    it('cancels the open recovery charge and prices its replacement on the day', async () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('SUSPENDED')
        .withSuspension('NON_PAYMENT', new Date('2026-03-05T00:00:00Z'))
        .withTrialEndsAt(null)
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(LONG_AGO).build(),
        ])
        .build();
      await h.seedTenant(subscription);
      const old = await h.seedCharge(subscription, { kind: 'RECOVERY', dueDate: '2026-03-17' });

      const reissue = await h.chargePlanner.recovery(subscription, h.clock.now());

      expect(reissue!.cancelled.id).toBe(old.id);
      expect(reissue!.cancelled.providerCancelPending).toBe(true);
      expect(reissue!.replacement.kind).toBe('RECOVERY');
      expect(reissue!.replacement.amount.amountMinor).toBe(4900);
    });
  });
});
