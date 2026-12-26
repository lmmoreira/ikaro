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
  const { entries, pagination } = await loadTenantBillingStatusEntries(
    subscriptions,
    charges,
    now,
    input,
  );
  return { items: entries.map((entry) => entry.item), pagination };
}

/** One row of the page with the raw facts it was built from, for a caller that derives more (the owner's list). */
export interface TenantBillingStatusEntry {
  summary: OperatorSubscriptionSummary;
  charges: OperatorChargeSummary | undefined;
  item: TenantBillingStatusItem;
}

/**
 * The page with each row's source facts. `excludeCompletedPurge` is opt-in: only the owner's
 * ordinary list asks for it; the key-guarded internal list never does, so its answer is unchanged.
 */
export async function loadTenantBillingStatusEntries(
  subscriptions: ISubscriptionRepository,
  charges: IChargeRepository,
  now: Date,
  input: ListTenantBillingStatusUseCaseInput,
  options: { excludeCompletedPurge?: boolean } = {},
): Promise<{
  entries: TenantBillingStatusEntry[];
  pagination: ListTenantBillingStatusUseCaseResult['pagination'];
}> {
  const { items, total } = await subscriptions.listSummaries({
    status: input.status,
    tenantId: input.tenantId,
    ...(options.excludeCompletedPurge ? { excludeCompletedPurge: true } : {}),
    limit: input.limit,
    offset: input.offset,
  });
  const facts = await charges.summarizeForOperator(items.map((row) => row.tenantId));
  const factsByTenant = new Map(facts.map((summary) => [summary.tenantId, summary]));
  return {
    entries: items.map((row) => {
      const rowCharges = factsByTenant.get(row.tenantId);
      return { summary: row, charges: rowCharges, item: toItem(row, rowCharges, now) };
    }),
    pagination: {
      limit: input.limit,
      offset: input.offset,
      total,
      hasMore: input.offset + input.limit < total,
    },
  };
}
