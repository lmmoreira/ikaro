import type {
  BillingOperatorAccountDto,
  BillingOperatorAccountsResponse,
  BillingOperatorPriceDto,
} from '@ikaro/types';

// A tenant account as the owner's list returns it: an active, paid, non-exempt one by default. The
// dates are fixed calendar values (nothing here is compared with "now").
export function makeOperatorAccount(
  overrides: Partial<BillingOperatorAccountDto> = {},
): BillingOperatorAccountDto {
  return {
    tenantId: '0197b0a0-0000-7000-8000-0000000000a1',
    name: 'Lavacar BeloAuto',
    slug: 'lavacar-beloauto',
    status: 'ACTIVE',
    suspensionReason: null,
    exempt: false,
    trialEndsAt: null,
    graceUntil: null,
    pastDueSince: null,
    suspendedAt: null,
    hasEverPaid: true,
    overdueDays: null,
    lastCharge: {
      id: 'charge-1',
      kind: 'PERIOD',
      status: 'PAID',
      amountMinor: 18700,
      currency: 'BRL',
      dueDate: '2026-12-12',
    },
    openRecovery: null,
    purgeJob: null,
    canDelete: false,
    deleteAvailableAt: null,
    providerCancellationPending: false,
    ...overrides,
  };
}

export function makeOperatorAccountsPage(
  items: BillingOperatorAccountDto[],
  total = items.length,
  offset = 0,
): BillingOperatorAccountsResponse {
  return {
    items,
    pagination: { limit: 25, offset, total, hasMore: offset + items.length < total },
  };
}

export function makeOperatorPrice(
  overrides: Partial<BillingOperatorPriceDto> = {},
): BillingOperatorPriceDto {
  return {
    featureKey: 'HOTSITE',
    tier: 'STANDARD',
    cycle: 'MONTHLY',
    currency: 'BRL',
    amountMinor: 4900,
    selectable: true,
    upcoming: null,
    ...overrides,
  };
}
