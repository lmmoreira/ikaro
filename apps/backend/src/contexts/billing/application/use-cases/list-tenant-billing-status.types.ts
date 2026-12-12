import type { SubscriptionStatus, SuspensionReason } from '../../domain/subscription.types';
import type { OperatorChargeFact } from '../ports/charge-repository.port';

export interface ListTenantBillingStatusUseCaseInput {
  status?: SubscriptionStatus;
  tenantId?: string;
  limit: number;
  offset: number;
}

export interface TenantBillingStatusItem {
  tenantId: string;
  status: SubscriptionStatus;
  suspensionReason: SuspensionReason | null;
  exempt: boolean;
  trialEndsAt: string | null;
  graceUntil: string | null;
  pastDueSince: string | null;
  suspendedAt: string | null;
  hasEverPaid: boolean;
  /** Whole days since the oldest `OVERDUE` charge's due date, counted in the subscription's zone; `null` when none is overdue. */
  overdueDays: number | null;
  /** The latest non-`CANCELED` charge, or `null` for a tenant with no charge. */
  lastCharge: OperatorChargeFact | null;
  /** The open `RECOVERY` charge, or `null`. */
  openRecovery: OperatorChargeFact | null;
}

export interface ListTenantBillingStatusUseCaseResult {
  items: TenantBillingStatusItem[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}
