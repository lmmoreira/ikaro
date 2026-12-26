import { SubscriptionBuilder } from '../../../test/builders/billing';
import { PURGE_MIN_SUSPENSION_HOURS } from './billing-constants';
import { operatorDeleteAvailability } from './purge-admission';
import type { Subscription } from './subscription.aggregate';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const MIN_MS = PURGE_MIN_SUSPENSION_HOURS * HOUR_MS;

const suspendedFor = (ms: number): SubscriptionBuilder =>
  new SubscriptionBuilder().withSuspension('NON_PAYMENT', new Date(NOW.getTime() - ms));

/** The facts the owner's list reads from a summary row, taken from the aggregate it summarises. */
function factsOf(subscription: Subscription, isPlatformOwner: boolean) {
  return {
    status: subscription.status,
    suspendedAt: subscription.suspendedAt,
    exempt: subscription.exempt,
    suspensionReason: subscription.suspensionReason,
    hasEverPaid: subscription.hasEverPaid,
    purgeRequestedAt: subscription.purgeRequestedAt,
    isPlatformOwner,
  };
}

const MATRIX: { name: string; subscription: Subscription; isPlatformOwner: boolean }[] = [
  {
    name: 'suspended 23 h 59',
    subscription: suspendedFor(MIN_MS - 60_000).build(),
    isPlatformOwner: false,
  },
  {
    name: 'suspended exactly 24 h',
    subscription: suspendedFor(MIN_MS).build(),
    isPlatformOwner: false,
  },
  {
    name: 'suspended 48 h',
    subscription: suspendedFor(2 * MIN_MS).build(),
    isPlatformOwner: false,
  },
  {
    name: 'active',
    subscription: new SubscriptionBuilder().withStatus('ACTIVE').build(),
    isPlatformOwner: false,
  },
  {
    name: 'exempt and suspended 48 h',
    subscription: suspendedFor(2 * MIN_MS)
      .withExempt(true)
      .build(),
    isPlatformOwner: false,
  },
  {
    name: "Ikaro's own tenant, suspended 48 h",
    subscription: suspendedFor(2 * MIN_MS).build(),
    isPlatformOwner: true,
  },
  {
    name: 'purge already requested',
    subscription: suspendedFor(2 * MIN_MS)
      .withPurgeRequestedAt(new Date(NOW.getTime() - HOUR_MS))
      .build(),
    isPlatformOwner: false,
  },
  {
    name: 'own tenant with a purge already requested (the owner refusal comes first)',
    subscription: suspendedFor(2 * MIN_MS)
      .withPurgeRequestedAt(new Date(NOW.getTime() - HOUR_MS))
      .build(),
    isPlatformOwner: true,
  },
];

describe('operatorDeleteAvailability (UC-147, the owner list canDelete)', () => {
  it('offers_a_tenant_suspended_exactly_24h_and_names_when_a_younger_one_becomes_available', () => {
    expect(operatorDeleteAvailability(factsOf(suspendedFor(MIN_MS).build(), false), NOW)).toEqual({
      canDelete: true,
      availableAt: null,
    });
    const young = suspendedFor(MIN_MS - 60_000).build();
    expect(operatorDeleteAvailability(factsOf(young, false), NOW)).toEqual({
      canDelete: false,
      availableAt: new Date(NOW.getTime() + 60_000),
    });
  });

  it.each([
    ['active', new SubscriptionBuilder().withStatus('ACTIVE').build()],
    [
      'exempt',
      suspendedFor(2 * MIN_MS)
        .withExempt(true)
        .build(),
    ],
  ])('refuses_an_%s_tenant_with_no_date', (_name, subscription) => {
    expect(operatorDeleteAvailability(factsOf(subscription, false), NOW)).toEqual({
      canDelete: false,
      availableAt: null,
    });
  });

  it('refuses_the_own_tenant_and_a_tenant_with_a_purge_already_requested_with_no_date', () => {
    const old = suspendedFor(2 * MIN_MS).build();
    expect(operatorDeleteAvailability(factsOf(old, true), NOW)).toEqual({
      canDelete: false,
      availableAt: null,
    });
    const requested = suspendedFor(2 * MIN_MS)
      .withPurgeRequestedAt(NOW)
      .build();
    expect(operatorDeleteAvailability(factsOf(requested, false), NOW)).toEqual({
      canDelete: false,
      availableAt: null,
    });
  });

  it.each(MATRIX)(
    'parity_with_Subscription.assertPurgeAdmissible: $name',
    ({ subscription, isPlatformOwner }) => {
      let refusal: { availableAt: Date | null } | null = null;
      try {
        subscription.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, isPlatformOwner);
      } catch (error) {
        refusal = { availableAt: (error as { availableAt?: Date | null }).availableAt ?? null };
      }

      expect(operatorDeleteAvailability(factsOf(subscription, isPlatformOwner), NOW)).toEqual({
        canDelete: refusal === null,
        availableAt: refusal?.availableAt ?? null,
      });
    },
  );
});
