import { SubscriptionBuilder } from '../../../test/builders/billing';
import type { PlanChanged } from './events/plan-changed.event';

const record = (
  delta: Parameters<ReturnType<SubscriptionBuilder['build']>['recordPlanChanged']>[0]['delta'],
  effectiveFrom: Date | null = new Date('2026-12-01T03:00:00Z'),
) => {
  const subscription = new SubscriptionBuilder().withStatus('ACTIVE').withTrialEndsAt(null).build();
  subscription.recordPlanChanged({
    delta,
    effectiveFrom,
    newTotalMinor: 8800,
    recipientEmail: 'billing@example.test',
    correlationId: 'corr-1',
  });
  return subscription;
};

describe('Subscription.recordPlanChanged (UC-136, M26-S19b)', () => {
  it('raises PlanChanged with the delta, the priced total, the currency and the effective instant', () => {
    const subscription = record({
      added: [{ featureKey: 'CHATBOT', tier: 'PLUS' }],
      removed: [{ featureKey: 'CHATBOT', tier: 'BASIC' }],
    });

    const [event] = subscription.domainEvents as PlanChanged[];

    expect(event.eventName).toBe('PlanChanged');
    expect(event.tenantId).toBe(subscription.tenantId);
    expect(event.correlationId).toBe('corr-1');
    expect(event.data).toEqual({
      subscriptionId: subscription.id,
      recipientEmail: 'billing@example.test',
      effectiveFrom: '2026-12-01T03:00:00.000Z',
      cycle: 'MONTHLY',
      newTotalMinor: 8800,
      currency: subscription.currency,
      added: [{ featureKey: 'CHATBOT', tier: 'PLUS' }],
      removed: [{ featureKey: 'CHATBOT', tier: 'BASIC' }],
    });
  });

  it('carries a null effectiveFrom for a selection saved while suspended', () => {
    const subscription = record(
      { added: [{ featureKey: 'BOOKING', tier: 'STANDARD' }], removed: [] },
      null,
    );

    expect((subscription.domainEvents[0] as PlanChanged).data.effectiveFrom).toBeNull();
  });

  it('raises nothing for a save that changed nothing', () => {
    expect(record({ added: [], removed: [] }).domainEvents).toEqual([]);
  });
});
