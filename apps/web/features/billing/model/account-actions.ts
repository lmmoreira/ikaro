import { countrySpec } from '@ikaro/i18n';
import type { BillingSuspensionReason, TenantAccessStatus } from '@ikaro/types';

// The grace deadline is the end of the chosen day in Brasília, as the field's hint says, whatever time
// zone the owner's own tenant is set to. Saving it and showing it both read this zone.
export const GRACE_TIMEZONE = countrySpec('BR').defaultTimezone;

// What the owner's account list offers per row (UC-111, UC-137), in one function so the list and the
// action pages can never disagree. The backend stays the authority: every refusal can still happen on
// a stale list, and the page then shows the typed error instead of trusting the row.

export type AccountRowAction = 'grace' | 'suspend' | 'unsuspend' | 'exempt' | 'clearExempt';

// The route segment each row action opens (`/dashboard/platform/accounts/<id>/<segment>`): setting
// and clearing `exempt` are one page, which reads the account's current flag.
export type AccountActionRoute = 'suspend' | 'unsuspend' | 'grace' | 'exempt';

export interface AccountActionFacts {
  readonly tenantId: string;
  readonly status: TenantAccessStatus;
  readonly suspensionReason: BillingSuspensionReason | null;
  readonly exempt: boolean;
}

// Only an operator suspension can be lifted by hand; a payment-based one (`NON_PAYMENT`, `CANCELED`,
// `PAYMENT_REVERSED`) ends with the payment, or by making the account exempt (UC-111 A2).
function actionsOfState({ status, suspensionReason }: AccountActionFacts): AccountRowAction[] {
  if (status === 'SUSPENDED') {
    return suspensionReason === 'OPERATOR' ? ['unsuspend', 'exempt'] : ['exempt'];
  }
  if (status === 'PAST_DUE') return ['grace', 'suspend', 'exempt'];
  return ['suspend', 'exempt'];
}

export function accountActionsOf(
  facts: AccountActionFacts,
  ownTenantId: string,
): readonly AccountRowAction[] {
  // Ikaro's own account is never acted on from here (suspending it would lock the owner out, and
  // the backend refuses to clear its exempt flag).
  if (facts.tenantId === ownTenantId) return [];
  // An exempt account has free access: the only case is taking that away.
  if (facts.exempt) return ['clearExempt'];
  return actionsOfState(facts);
}

export function routeOfAction(action: AccountRowAction): AccountActionRoute {
  return action === 'clearExempt' ? 'exempt' : action;
}

// The badge the action pages show in the topbar: the account's situation, `exempt` taking over.
export type AccountSituation = 'ACTIVE' | 'TRIALING' | 'PAST_DUE' | 'SUSPENDED' | 'EXEMPT';

export function situationOf(facts: AccountActionFacts): AccountSituation {
  return facts.exempt ? 'EXEMPT' : facts.status;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// The earliest grace the page names in its hint: 14 days after the account went past due, and never
// before a grace already set. Display only: the backend decides (`409 BILLING_GRACE_NOT_ALLOWED`).
export const MIN_GRACE_DAYS_AFTER_PAST_DUE = 14;

export function earliestGraceInstant(
  pastDueSince: string | null,
  graceUntil: string | null,
): Date | null {
  const candidates: number[] = [];
  if (pastDueSince !== null) {
    candidates.push(new Date(pastDueSince).getTime() + MIN_GRACE_DAYS_AFTER_PAST_DUE * DAY_MS);
  }
  if (graceUntil !== null) candidates.push(new Date(graceUntil).getTime());
  return candidates.length === 0 ? null : new Date(Math.max(...candidates));
}

// The instant a calendar day ends in a time zone (23:59:59, the zone's own offset on that day), for the
// grace date the owner picks ("Horário de Brasília, fim do dia"). The offset comes from `Intl`, never
// a constant, so a zone with daylight saving is right too.
export function endOfDayInstant(isoDay: string, timezone: string): string {
  const [year, month, day] = isoDay.split('-').map(Number);
  const guess = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, 23, 59, 59));
  const offsetText =
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' })
      .formatToParts(guess)
      .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
  const match = /GMT(?:([+-])(\d{2}):(\d{2}))?/.exec(offsetText);
  const sign = match?.[1] === '-' ? -1 : 1;
  const offsetMinutes = match?.[2] ? sign * (Number(match[2]) * 60 + Number(match[3])) : 0;
  return new Date(guess.getTime() - offsetMinutes * 60_000).toISOString();
}
