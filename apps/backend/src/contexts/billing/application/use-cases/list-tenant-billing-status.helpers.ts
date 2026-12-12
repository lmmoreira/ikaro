import { daysBetweenUTC, todayInTimezone } from '../../../../shared/utils/calendar-date';
import { iso } from '../helpers/billing-summary.helper';
import type { IChargeRepository, OperatorChargeSummary } from '../ports/charge-repository.port';
import type {
  ISubscriptionRepository,
  OperatorSubscriptionSummary,
} from '../ports/subscription-repository.port';
import type {
  ListTenantBillingStatusUseCaseInput,
  ListTenantBillingStatusUseCaseResult,
  TenantBillingStatusItem,
} from './list-tenant-billing-status.types';

function toItem(
  row: OperatorSubscriptionSummary,
  charges: OperatorChargeSummary | undefined,
  now: Date,
): TenantBillingStatusItem {
  const overdueSince = charges?.oldestOverdueDueDate ?? null;
  return {
    tenantId: row.tenantId,
    status: row.status,
    suspensionReason: row.suspensionReason,
    exempt: row.exempt,
    trialEndsAt: iso(row.trialEndsAt),
    graceUntil: iso(row.graceUntil),
    pastDueSince: iso(row.pastDueSince),
    suspendedAt: iso(row.suspendedAt),
    hasEverPaid: row.hasEverPaid,
    // Local days in the subscription's own zone, so the age never flips at UTC midnight.
    overdueDays:
      overdueSince === null
        ? null
        : Math.max(0, daysBetweenUTC(overdueSince, todayInTimezone(row.timezone, now))),
    lastCharge: charges?.lastCharge ?? null,
    openRecovery: charges?.openRecovery ?? null,
  };
}

/**
 * One page of the operator's investigation lookup (UC-111): the subscription facts and, from one
 * batched tenant-scoped query (no query per row), the Charge-derived facts of each tenant. The
 * one read behind both the key-guarded list and the owner's dashboard list (M26-S42).
 */
export async function loadTenantBillingStatusPage(
  subscriptions: ISubscriptionRepository,
  charges: IChargeRepository,
  now: Date,
  input: ListTenantBillingStatusUseCaseInput,
): Promise<ListTenantBillingStatusUseCaseResult> {
  const { items, total } = await subscriptions.listSummaries({
    status: input.status,
    tenantId: input.tenantId,
    limit: input.limit,
    offset: input.offset,
  });
  const facts = await charges.summarizeForOperator(items.map((row) => row.tenantId));
  const factsByTenant = new Map(facts.map((summary) => [summary.tenantId, summary]));
  return {
    items: items.map((row) => toItem(row, factsByTenant.get(row.tenantId), now)),
    pagination: {
      limit: input.limit,
      offset: input.offset,
      total,
      hasMore: input.offset + input.limit < total,
    },
  };
}
