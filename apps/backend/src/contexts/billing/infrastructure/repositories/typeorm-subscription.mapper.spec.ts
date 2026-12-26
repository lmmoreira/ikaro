import { SubscriptionEntityBuilder } from '../../../../test/builders/billing/subscription-entity.builder';
import {
  subscriptionToDomain,
  subscriptionToEntity,
  subscriptionToOperatorSummary,
  subscriptionUpdateSet,
} from './typeorm-subscription.mapper';

describe('purgeRequestedAt mapping (M27-S01)', () => {
  const requestedAt = new Date('2026-12-14T10:00:00Z');

  it('reads the column into the aggregate, set and null', () => {
    const marked = new SubscriptionEntityBuilder().withPurgeRequestedAt(requestedAt).build();
    const unmarked = new SubscriptionEntityBuilder().build();

    expect(subscriptionToDomain(marked, []).purgeRequestedAt).toEqual(requestedAt);
    expect(subscriptionToDomain(unmarked, []).purgeRequestedAt).toBeNull();
  });

  it('writes the aggregate back to the column and keeps it in the UPDATE set', () => {
    const subscription = subscriptionToDomain(
      new SubscriptionEntityBuilder().withVersion(2).build(),
      [],
    );
    subscription.requestPurge(requestedAt);

    const entity = subscriptionToEntity(subscription, 3);

    expect(entity.purgeRequestedAt).toEqual(requestedAt);
    // `subscriptionUpdateSet` is an allowlist: a column missing here is never persisted by save().
    expect(subscriptionUpdateSet(entity)).toHaveProperty('purgeRequestedAt', requestedAt);
  });
});

describe('subscriptionToOperatorSummary', () => {
  it('maps the subscription state and the timezone the operator list needs', () => {
    const trialEndsAt = new Date('2026-12-01T03:00:00Z');
    const pastDueSince = new Date('2026-11-01T03:00:00Z');
    const graceUntil = new Date('2026-11-20T03:00:00Z');
    const suspendedAt = new Date('2026-11-25T03:00:00Z');
    const purgeRequestedAt = new Date('2026-12-10T03:00:00Z');
    const entity = new SubscriptionEntityBuilder()
      .withStatus('SUSPENDED')
      .withSuspension('NON_PAYMENT', suspendedAt)
      .withTimezone('America/New_York')
      .withTrialEndsAt(trialEndsAt)
      .withPastDueSince(pastDueSince)
      .withGraceUntil(graceUntil)
      .withExempt(true)
      .withHasEverPaid(true)
      .withPurgeRequestedAt(purgeRequestedAt)
      .build();

    expect(subscriptionToOperatorSummary(entity)).toEqual({
      tenantId: entity.tenantId,
      timezone: 'America/New_York',
      status: 'SUSPENDED',
      suspensionReason: 'NON_PAYMENT',
      exempt: true,
      trialEndsAt,
      graceUntil,
      pastDueSince,
      suspendedAt,
      hasEverPaid: true,
      purgeRequestedAt,
    });
  });

  it('keeps the optional dates and the reason null for a plain trial', () => {
    const entity = new SubscriptionEntityBuilder().withTrialEndsAt(null).build();

    expect(subscriptionToOperatorSummary(entity)).toMatchObject({
      status: 'TRIALING',
      suspensionReason: null,
      trialEndsAt: null,
      graceUntil: null,
      pastDueSince: null,
      suspendedAt: null,
      exempt: false,
      hasEverPaid: false,
      purgeRequestedAt: null,
    });
  });
});
